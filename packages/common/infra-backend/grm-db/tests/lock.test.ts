import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * `tryLock` 的双方言验收：跨进程互斥的唯一入口。
 *
 * ## 这份用例在守什么
 *
 * 这条能力长期挂在台账的「已知缺口」里（「互斥降级为进程内锁，影响仅限多实例」）。
 * 台账当时把它写成「后提交者赢」，那对**写**是对的，但对 `AssemblyRuntime`、
 * 推送采集与保留期清理不对 —— 它们是**选主**：两个实例同时跑就是重复轮询、
 * 重复落库、重复删历史，不是「谁赢」。所以这里每条断言都对应一个会在多实例
 * 生产上现形的可观测后果，而不是「函数被调到了」。
 *
 * ## 两种方言断言的**不是同一件事**
 *
 * | 方言 | 能证明什么 |
 * | --- | --- |
 * | PostgreSQL | 两条**独立连接**（= 两个实例、两个池）之间确实互斥 —— 真的跨进程证据 |
 * | sql.js | 同一份内存库上的两个连接对象之间互斥 —— 进程内证据，**不能**当跨进程证据 |
 *
 * 所以 sql.js 那几条不写「跨实例」，只写「同库的两个视图」：把它伪装成跨进程
 * 证明，会让下一个改这块的人以为「桌面交付也有跨实例保护」。
 *
 * ## 为什么 `block` 有返回值
 *
 * 签名是 `tryLock<T>(key, () => Promise<T>): Promise<T | null>`，与 Kotlin
 * `DatabaseLock.tryExecute` 的 `T?` 同形。主要用法是「拿到锁之后跑一次同步并
 * 返回受影响行数」（`MenuCatalogService.synchronize`）。只给 `boolean` 会逼调用方
 * 在闭包里挂一个外部变量，而「没拿到锁时去读那个变量」是必踩的坑 ——
 * 所以下面每条都顺手断言了返回值原样透出。
 */

const PG_DATABASE = 'wt_grm_db_test'

describe('tryLock（PostgreSQL，两条独立连接 = 两个实例）', () => {
  let first: Awaited<ReturnType<typeof openPostgres>>
  let second: Awaited<ReturnType<typeof openPostgres>>

  beforeAll(async () => {
    // 两条**独立**的 `Db`（各自一个池）：同一条 Db 内的互斥只能说明进程内集合生效，
    // 而这条能力存在的全部理由正是「进程之外还有另一个实例」。
    first = await openPostgres({ database: PG_DATABASE })
    second = await openPostgres({ database: PG_DATABASE })
  })
  afterAll(async () => {
    await first.dispose()
    await second.dispose()
  })

  test('持有期间另一个实例拿不到同一把键，释放后立刻能拿到', async () => {
    let fromSecondInsideLock = null as boolean | null
    const affected = await first.db.tryLock('iot.assembly.runtime', async () => {
      fromSecondInsideLock =
        (await second.db.tryLock('iot.assembly.runtime', async () => 0)) !== null
      return 42
    })
    const afterRelease = await second.db.tryLock('iot.assembly.runtime', async () => 0)

    expect(affected).toBe(42)
    expect(fromSecondInsideLock).toBe(false)
    // 拿不到锁给的是 `null` 而不是「空任务的 undefined / 0 个受影响行」——
    // 后者能骗过 `if (!x)`，于是「没抢到锁」被当成「跑完了，改了 0 行」。
    expect(afterRelease).toBe(0)
  })

  test('同一条连接上的重入拿不到锁，且不执行内层 block', async () => {
    let innerRan = false
    let innerAcquired = null as boolean | null
    const outer = await first.db.tryLock('probe.reentrant', async () => {
      innerAcquired =
        (await first.db.tryLock('probe.reentrant', async () => {
          innerRan = true
          return 1
        })) !== null
      return 'outer'
    })

    // 语义与 Kotlin 一致：**不等待**，重复进入立刻拿不到。
    // 换成「等自己释放」会死锁 —— 持有者就是自己。
    expect(outer).toBe('outer')
    expect(innerAcquired).toBe(false)
    expect(innerRan).toBe(false)
  })

  test('不同键互不阻塞（选主是按任务的，不是全局一把锁）', async () => {
    let innerAcquired = null as boolean | null
    const outer = await first.db.tryLock('probe.key-a', async () => {
      // 采集 tick 与保留期清理是两个任务，各自一把锁 —— 一把全局锁会让
      // 「清理跑 6 小时」把采集一起堵住。
      innerAcquired = (await second.db.tryLock('probe.key-b', async () => 1)) !== null
      return 'outer'
    })
    expect(outer).toBe('outer')
    expect(innerAcquired).toBe(true)
  })

  test('block 抛错时锁仍然释放，且异常原样抛出', async () => {
    const boom = new Error('probe: block 失败')
    await expect(
      first.db.tryLock('probe.throws', async () => {
        throw boom
      }),
    ).rejects.toBe(boom)

    // 少 `finally` 里那次解锁的症状是「一次失败之后这个任务永远不再执行」——
    // 锁挂在那条被归还池里的连接上，而日志里只有第一次的异常。
    expect(await second.db.tryLock('probe.throws', async () => 'ok')).toBe('ok')
  })

  test('反复获取不泄漏连接（池只有 max=2 条）且不留残留锁', async () => {
    const results: (number | null)[] = []
    for (let index = 0; index < 6; index += 1) {
      results.push(await first.db.tryLock('probe.sequential', async () => index))
    }
    // 少 `session.release()` 的症状是第 3 次开始挂到 `connectionTimeoutMillis`。
    expect(results).toEqual([0, 1, 2, 3, 4, 5])

    // 少 `pg_advisory_unlock` 的症状是次数不是 0，且此后同一键永久拿不到。
    //
    // 判据必须**按键过滤**，不能只数 `locktype = 'advisory'`：
    // `pg_locks` 是整个**实例**的视图，不只是当前库。这条断言原先数全实例，
    // 于是同一台机器上任何一个邻居库（实测：`wt_dress`，2026-11-27 起一条 idle
    // 会话持有的锁）都会让它红 —— 而那次红与本包的解锁逻辑一个字都没关系。
    // 这不是「偶发」：邻居库只要还有人在用，这条就永远红，且假红的方向是
    // 「看起来像自己没解锁」。锁的键就是 `hashtextextended($1, 0)`（见
    // `driver/postgres.ts` 的 `tryLock`），按同一表达式过滤才是这条用例想问的问题。
    const { rows } = await first.db.connection().query<{ n: unknown }>(
      `select count(*) as n from pg_locks
        where locktype = 'advisory'
          and database = (select oid from pg_database where datname = current_database())
          and ((classid::bigint << 32) | objid::bigint)
              = (hashtextextended($1, 0) & x'ffffffffffffffff'::bigint)`,
      ['probe.sequential'],
    )
    expect(Number(rows[0]?.n)).toBe(0)
  })
})

describe('holdLock（PostgreSQL，实例槽位用的长期占位）', () => {
  let first: Awaited<ReturnType<typeof openPostgres>>
  let second: Awaited<ReturnType<typeof openPostgres>>

  beforeAll(async () => {
    first = await openPostgres({ database: PG_DATABASE })
    second = await openPostgres({ database: PG_DATABASE })
  })
  afterAll(async () => {
    await first.dispose()
    await second.dispose()
  })

  test('占住期间第二个实例拿不到，release 后立刻能拿到', async () => {
    // 这是本能力存在的唯一理由：主键发号器的槽位必须在**整个进程生命周期**里占住。
    // 用 `tryLock` 表达不了 —— 它的 block 一返回就放锁，下一个实例立刻抢到同一号。
    const hold = await first.db.holdLock('probe.slot')
    expect(hold).not.toBeNull()
    try {
      expect(await second.db.holdLock('probe.slot')).toBeNull()
      // 占着的时候 `alive()` 为真。宿主靠它发现「数据库端把会话掐了」。
      expect(await hold!.alive()).toBe(true)
    } finally {
      await hold!.release()
    }
    const again = await second.db.holdLock('probe.slot')
    expect(again).not.toBeNull()
    await again!.release()
  })

  test('release 幂等（关停路径会被调多次）', async () => {
    const hold = await first.db.holdLock('probe.slot.idempotent')
    expect(hold).not.toBeNull()
    await hold!.release()
    await hold!.release()
    // 释放之后再问 `alive()` 是 false，不是抛错。
    expect(await hold!.alive()).toBe(false)
  })

  test('持有时 `pg_locks` 里能看到这条会话（占位不是「以为占了」）', async () => {
    const key = 'probe.slot.observable'
    const hold = await first.db.holdLock(key)
    expect(hold).not.toBeNull()
    try {
      const { rows } = await first.db.connection().query<{ n: unknown }>(
        `select count(*) as n from pg_locks
          where locktype = 'advisory'
            and database = (select oid from pg_database where datname = current_database())
            and ((classid::bigint << 32) | objid::bigint)
                = (hashtextextended($1, 0) & x'ffffffffffffffff'::bigint)`,
        [key],
      )
      expect(Number(rows[0]?.n)).toBe(1)
    } finally {
      await hold!.release()
    }
  })

  test('持有者把连接池关掉 → 第二个实例能接管（进程崩溃后的回收路径）', async () => {
    // 进程崩溃时宿主没有机会 `release()`，锁的正确回收靠「会话结束即释放」。
    // 这条用例模拟的是那个形态：`dispose()` 等于进程消失。
    const crashed = await openPostgres({ database: PG_DATABASE })
    const hold = await crashed.db.holdLock('probe.slot.crash')
    expect(hold).not.toBeNull()
    expect(await second.db.holdLock('probe.slot.crash')).toBeNull()

    await crashed.dispose()
    expect(await hold!.alive()).toBe(false)

    const taken = await second.db.holdLock('probe.slot.crash')
    expect(taken).not.toBeNull()
    await taken!.release()
  })
})

describe('tryLock（sql.js，同一份内存库的两个连接对象）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
  })
  afterAll(async () => { await opened.dispose() })

  test('重入拿不到锁，释放后能再拿到', async () => {
    let innerAcquired = null as boolean | null
    const outer = await opened.db.tryLock('probe.reentrant', async () => {
      innerAcquired = (await opened.db.tryLock('probe.reentrant', async () => 1)) !== null
      return 7
    })
    expect(outer).toBe(7)
    expect(innerAcquired).toBe(false)
    expect(await opened.db.tryLock('probe.reentrant', async () => 7)).toBe(7)
  })

  test('withNaming() 造出的另一条连接共享同一把键', async () => {
    // 按**连接对象**分锁集合的话这里会拿到锁（两个对象各一份 Set），
    // 而它们写的是同一份数据 —— 那正是这条用例要挡的静默缺陷。
    const view = opened.db.connection().withNaming?.({ tables: {}, columns: {} })
    expect(view).toBeDefined()

    let fromView = null as boolean | null
    const outer = await opened.db.tryLock('shared.key', async () => {
      fromView = (await view!.tryLock!('shared.key', async () => 1)) !== null
      return 'outer'
    })
    expect(outer).toBe('outer')
    expect(fromView).toBe(false)
  })

  test('block 抛错时锁仍然释放', async () => {
    await expect(
      opened.db.tryLock('probe.throws', async () => {
        throw new Error('probe: block 失败')
      }),
    ).rejects.toThrow('probe: block 失败')
    expect(await opened.db.tryLock('probe.throws', async () => 'ok')).toBe('ok')
  })
})
