import { describe, expect, test } from 'bun:test'
import { AsyncLocalStorage as NativeAsyncLocalStorage } from 'node:async_hooks'
import initSqlJs from 'sql.js'
import { AsyncLocalStorage } from '../backend/shim/async-hooks.ts'
import { Db } from '../backend/index.ts'
import { SystemPostProbe } from './support/models.ts'
import { openSqlJs } from './support/harness.ts'
import { POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

/**
 * 浏览器侧 `async_hooks` 替身的**语义对照**与**真事务验收**。
 *
 * ## 为什么需要这一组
 *
 * 那个 shim 存在的唯一理由是：`@ts-grm/sql` 用 `AsyncLocalStorage` 承载事务上下文
 * （`dist/index.mjs:5014` 的 `transactionStorage`），而浏览器里没有这个模块。
 * 「构建能过」只证明符号解析得上，**不能证明事务还对**。所以这一组分两段：
 *
 * 1. 与 `node:async_hooks` 原生实现**逐条对拍**三处语义（顺序 / 嵌套 / 同步）；
 * 2. 用**真的 sql.js 库**跑真事务（提交 / 回滚），断言数据真的落库或真的没落。
 *
 * ## 一条已知边界
 *
 * 并发交叉的事务在这份实现里会串（纯 JS 拿不到续体身份）。这条不是缺陷报告而是
 * **契约**：它写在 `backend/shim/async-hooks.ts` 的文件头，并由下面第 4 条用例
 * **钉住**（断言它确实会串）。钉住的原因是防止有人以为它是完整的替换实现 ——
 * 一旦浏览器形态开始并发开事务，这里会红，而不是在生产上静默串数据。
 */

describe('AsyncLocalStorage 替身与原生实现', () => {
  test('顺序 run：三段取值与原生逐字相同，结束后为空', async () => {
    const log = await observeSequential(new AsyncLocalStorage<{ tx: string }>())
    const native = await observeSequential(new NativeAsyncLocalStorage<{ tx: string }>())
    expect(log).toEqual(native)
    expect(log).toEqual([['T1-start', 'T1'], ['T1-mid', 'T1'], ['T2-start', 'T2'], ['after', 'undefined']])
  })

  test('嵌套 run：内层结束回落到外层（savepoint 语义），与原生相同', async () => {
    const log = await observeNested(new AsyncLocalStorage<{ tx: string }>())
    expect(log).toEqual(await observeNested(new NativeAsyncLocalStorage<{ tx: string }>()))
    expect(log).toEqual([['inner', 'inner'], ['back-to-outer', 'outer']])
  })

  test('同步 run：体内可见、体外消失', () => {
    const storage = new AsyncLocalStorage<{ tx: string }>()
    expect(storage.run({ tx: 'sync' }, () => storage.getStore()?.tx)).toBe('sync')
    expect(storage.getStore()).toBeUndefined()
  })

  /**
   * **契约**：并发交叉会串。原生实现不串 —— 这条用例把差异写死，
   * 让「替换实现不完整」这件事在测试里可见，而不是等到生产上串数据。
   */
  test('并发交叉：替身会串（已知边界），原生不会', async () => {
    const observed = await observeConcurrent(new AsyncLocalStorage<{ tx: string }>())
    const native = await observeConcurrent(new NativeAsyncLocalStorage<{ tx: string }>())
    expect(native).toEqual(['A0=A', 'B0=B', 'A1=A', 'B1=B', 'A2=A', 'B2=B'])
    // 替身：`getStore()` 永不为 undefined（探针实测），但会读到另一条并发事务。
    expect(observed.every((entry) => !entry.endsWith('=undefined'))).toBe(true)
    expect(observed).not.toEqual(native)
  })
})

describe('替身下的真 sql.js 事务', () => {
  /**
   * 这条是 shim 的**验收判据**：`@ts-grm/sql` 的 `transactionStorage` 若失效，
   * sql.js 的 `begin/commit` 会退化成自动提交（写进去了但回滚不掉），或者
   * 回滚把别的事务一起回掉。两种都会在这里表现为行数不对。
   */
  test('提交落库、回滚不落库', async () => {
    const SQL = await initSqlJs()
    const opened = await openSqlJs(SQL as never)
    try {
      const { db, raw } = opened
      db.registerModels('probe', [SystemPostProbe])
      await db.ready()
      await db.connection().query(POST_DDL_SQLITE)
      await seedPosts(db.connection())

      const before = await countPosts(raw)
      expect(before).toBe(3)

      // 1) 提交：事务里插一行，结束后库里真的多一行。
      await db.transaction(async (session) => {
        await session.query(
          'insert into system_post_probe (id, create_time, code, sort, status) values (?, ?, ?, ?, ?)',
          [101, '2026-02-02 00:00:00', 'committed', 1, 0],
        )
      })
      expect(await countPosts(raw)).toBe(4)

      // 2) 回滚：事务里插一行再抛错，库里必须还是 4 行。
      await expect(db.transaction(async (session) => {
        await session.query(
          'insert into system_post_probe (id, create_time, code, sort, status) values (?, ?, ?, ?, ?)',
          [102, '2026-02-02 00:00:00', 'rolled-back', 1, 0],
        )
        throw new Error('rollback please')
      })).rejects.toThrow('rollback please')
      expect(await countPosts(raw)).toBe(4)

      // 3) 回滚之后还能再开事务（帧栈没被污染）。
      await db.transaction(async (session) => {
        await session.query(
          'insert into system_post_probe (id, create_time, code, sort, status) values (?, ?, ?, ?, ?)',
          [103, '2026-02-02 00:00:00', 'after-rollback', 1, 0],
        )
      })
      expect(await countPosts(raw)).toBe(5)
    } finally {
      await opened.dispose()
    }
  })
})

/**
 * 两种实现共用的**结构形状**。
 *
 * 不写 `typeof AsyncLocalStorage | typeof NativeAsyncLocalStorage`：两个类都有重载的
 * `run`，放进同一个联合后 TS 报 TS2349「Each member of the union type … has signatures,
 * but none of those signatures are compatible with each other」——报错点在调用处，
 * 看起来像用例写错。收成实例形状后原生与替身都直接满足，且仍然只能调这两个方法。
 */
interface StorageLike {
  getStore(): { readonly tx: string } | undefined
  run<R>(store: { readonly tx: string }, fn: () => R): R
}

/** 顺序两段事务的取值轨迹（与方言无关的纯时序观察）。 */
async function observeSequential(
  storage: StorageLike,
): Promise<readonly (readonly [string, string])[]> {
  const log: (readonly [string, string])[] = []
  const read = (): string => storage.getStore()?.tx ?? 'undefined'
  await storage.run({ tx: 'T1' }, async () => {
    log.push(['T1-start', read()])
    await new Promise((resolve) => setTimeout(resolve, 5))
    log.push(['T1-mid', read()])
  })
  await storage.run({ tx: 'T2' }, () => {
    log.push(['T2-start', read()])
  })
  log.push(['after', read()])
  return log
}

/** 嵌套 run：内层结束后必须回落到外层。 */
async function observeNested(
  storage: StorageLike,
): Promise<readonly (readonly [string, string])[]> {
  const log: (readonly [string, string])[] = []
  await storage.run({ tx: 'outer' }, async () => {
    await storage.run({ tx: 'inner' }, async () => {
      log.push(['inner', storage.getStore()?.tx ?? 'undefined'])
    })
    log.push(['back-to-outer', storage.getStore()?.tx ?? 'undefined'])
  })
  return log
}

/** 两个事务交错 await：原生各自守住自己的上下文。 */
async function observeConcurrent(
  storage: StorageLike,
): Promise<readonly string[]> {
  const log: string[] = []
  const unit = async (tx: string, delay: number): Promise<void> => {
    await storage.run({ tx }, async () => {
      for (let step = 0; step < 3; step += 1) {
        log.push(`${tx}${step}=${storage.getStore()?.tx ?? 'undefined'}`)
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    })
  }
  await Promise.all([unit('A', 5), unit('B', 9)])
  return log
}

/** 直接读 sql.js 原生库数行数（不经过被测代码）。 */
async function countPosts(raw: { exec(sql: string): unknown }): Promise<number> {
  const result = raw.exec('select count(*) as total from system_post_probe') as unknown as
    | readonly { readonly values: readonly (readonly unknown[])[] }[]
    | undefined
  return Number(result?.[0]?.values?.[0]?.[0] ?? -1)
}
