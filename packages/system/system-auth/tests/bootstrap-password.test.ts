import { describe, expect, test } from 'bun:test'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'
import type { DbConnection, DbSession } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import type { EntityManager } from 'typeorm'
import {
  ensureBootstrapAdminPassword,
  PUBLIC_ADMIN_PASSWORD_HASHES,
} from '../backend/bootstrap-password.ts'

/**
 * 门禁测试跑在**真 sql.js**上，不再是「记录 SQL 文本的假库」。
 *
 * 换掉假库的原因：门禁的写入已经改成 `repo.update(criteria, partial)`，SQL 由
 * TypeORM 生成。假库要么把生成的 SQL 抄一遍再断言它等于自己（什么也证明不了），
 * 要么就得假装理解 `WHERE ... IN (...)` —— 而真正会出错的恰恰是这些：
 * `IN` 的参数展开、`affected` 的取值、`update_time` 写成了 `Date` 而不是墙钟文本。
 *
 * 只建最小的四列：门禁只读 `id` + `password`、只写 `password` + `update_time`。
 * 其余 21 列不建也不会让任何语句报错（读侧是显式投影，不是 `SELECT *`）——
 * 一旦有人把门禁改成读整行，这里会立刻以 `no such column` 炸掉，这正是想要的信号。
 */
const SCHEMA = `
CREATE TABLE system_users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  password TEXT,
  update_time TEXT
)
`

interface Harness {
  /** 交给门禁的连接面（`persist` 被换成计数器，见下）。 */
  readonly db: {
    manager(): EntityManager
    transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
    persist(): Promise<void>
  }
  /** 真连接，用来准备夹具与断言结果。 */
  readonly connection: DbConnection
  readonly persisted: () => number
}

/**
 * 起一个内存 sql.js，写入一行 admin。
 *
 * `persist` 在内存方言上本来就是 `undefined`（只有挂了 `location` 的 sql.js 才有），
 * 所以这里把**真连接**包一层，只替换 `persist` 成一个计数器。包住的是唯一一个
 * 「调用方可见但不产生数据变化」的成员：`manager` / `transaction` 全部原样转发，
 * 事务与语句走的仍是驱动自己那条路径。
 */
async function openHarness(seedPassword: string): Promise<Harness> {
  const connection = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里的第一条语句（`platform-db` 与契约夹具里都踩过）。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await connection.query(trimmed)
    }
  }
  await connection.setEntities([...SYSTEM_ENTITIES])
  await connection.query(
    'INSERT INTO system_users (id, username, password, update_time) VALUES (?, ?, ?, ?)',
    [1, 'admin', seedPassword, '2026-01-01 00:00:00'],
  )

  let persistedCount = 0
  const db = {
    manager: () => connection.manager(),
    transaction: <T>(fn: (session: DbSession) => Promise<T>) => connection.transaction(fn),
    async persist(): Promise<void> {
      persistedCount += 1
    },
  }
  return { db, connection, persisted: () => persistedCount }
}

async function readPassword(connection: DbConnection): Promise<string | null> {
  const result = await connection.query<{ password: string | null }>(
    'SELECT password FROM system_users WHERE username = ?',
    ['admin'],
  )
  return result.rows[0]?.password ?? null
}

async function readUpdateTime(connection: DbConnection): Promise<string | null> {
  const result = await connection.query<{ update_time: string | null }>(
    'SELECT update_time FROM system_users WHERE username = ?',
    ['admin'],
  )
  return result.rows[0]?.update_time ?? null
}

describe('管理员初始凭据门禁', () => {
  test('公开种子必须提供私有密码后才会替换', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    await expect(ensureBootstrapAdminPassword(harness.db, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, {
      hasher: { hash: async () => 'hashed-private-password' },
    })).resolves.toBe('replaced')

    expect(await readPassword(harness.connection)).toBe('hashed-private-password')
    // `update_time` 必须是**墙钟文本**：用 `CURRENT_TIMESTAMP` 的话，`pg` 交回来的是
    // 带时区的 `Date`，而本仓所有时间列都是「不带时区的 `yyyy-MM-dd HH:mm:ss`」。
    expect(await readUpdateTime(harness.connection)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    // 事务已提交后必须显式落盘一次（sql.js 的字节导出）。
    expect(harness.persisted()).toBe(1)
  })

  test('缺少私有密码时拒绝启动且不写入', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[1])

    await expect(ensureBootstrapAdminPassword(harness.db, {}, {
      hasher: { hash: async () => 'unused' },
    })).rejects.toThrow('ADMIN_BOOTSTRAP_PASSWORD')

    expect(await readPassword(harness.connection)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[1])
    expect(harness.persisted()).toBe(0)
  })

  test('已经修改过的管理员密码永远保持不变', async () => {
    const harness = await openHarness('already-private')

    await expect(ensureBootstrapAdminPassword(harness.db, {
      ADMIN_BOOTSTRAP_PASSWORD: 'another-private-password',
    }, {
      hasher: { hash: async () => 'unused' },
    })).resolves.toBe('preserved')

    expect(await readPassword(harness.connection)).toBe('already-private')
    // 连 `update_time` 都不该动：门禁的「保留」不是「写回同样的值」。
    expect(await readUpdateTime(harness.connection)).toBe('2026-01-01 00:00:00')
    expect(harness.persisted()).toBe(0)
  })

  test('拒绝公开值和不符合长度策略的私有密码', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    await expect(ensureBootstrapAdminPassword(harness.db, {
      ADMIN_BOOTSTRAP_PASSWORD: 'admin123',
    }, {
      hasher: { hash: async () => 'unused' },
    })).rejects.toThrow('公开种子密码')
    await expect(ensureBootstrapAdminPassword(harness.db, {
      ADMIN_BOOTSTRAP_PASSWORD: 'short',
    }, {
      hasher: { hash: async () => 'unused' },
    })).rejects.toThrow('6 至 72')

    expect(await readPassword(harness.connection)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    expect(harness.persisted()).toBe(0)
  })

  test('长度上限按 UTF-8 字节算，不按字符数', async () => {
    // 24 个汉字 = 72 字节，正好在上限：Kotlin 的 `AdministratorAccountChange`
    // 判的是 `password.encodeToByteArray().size in 6..72`，这里必须同样接受。
    const accepted = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    await expect(ensureBootstrapAdminPassword(accepted.db, {
      ADMIN_BOOTSTRAP_PASSWORD: '密'.repeat(24),
    }, {
      hasher: { hash: async () => 'hashed-24-han' },
    })).resolves.toBe('replaced')
    expect(await readPassword(accepted.connection)).toBe('hashed-24-han')

    // 25 个汉字 = 75 字节超限，必须拒绝。
    // 若按字符数（25 < 72）就会放过 75 字节的口令 —— 而 BCrypt 只读前 72 字节，
    // 用户以为自己设了 75 字节的强口令，实际有效部分是前 72 字节。
    //
    // 每个用例都用**新的**库：`ensureBootstrapAdminPassword()` 在摘要已经不是公开
    // 种子时会直接返回 `preserved`，复用同一份状态会让第二个断言根本没走到长度校验。
    const rejected = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    await expect(ensureBootstrapAdminPassword(rejected.db, {
      ADMIN_BOOTSTRAP_PASSWORD: '密'.repeat(25),
    }, {
      hasher: { hash: async () => 'unused' },
    })).rejects.toThrow('6 至 72')
    expect(await readPassword(rejected.connection)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    expect(rejected.persisted()).toBe(0)
  })

  test('哈希期间另一实例完成替换时，本实例保留新密码而不是覆盖', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    // `hash` 在「第一次读」之后、「开事务」之前被 await —— 这段空档正是双实例启动
    // 的真实竞争窗口。这里用它把库里的行改成另一个实例刚写好的私有摘要。
    await expect(ensureBootstrapAdminPassword(harness.db, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, {
      hasher: {
        hash: async () => {
          await harness.connection.query(
            'UPDATE system_users SET password = ? WHERE username = ?',
            ['winner-from-another-instance', 'admin'],
          )
          return 'loser-would-have-written-this'
        },
      },
    })).resolves.toBe('preserved')

    // 事务里再读一次时已经不是公开种子，于是提前返回 0 命中数、一条 UPDATE 都没发。
    expect(await readPassword(harness.connection)).toBe('winner-from-another-instance')
    expect(harness.persisted()).toBe(0)
  })

  test('写入时的乐观锁：语句执行前密码已变，该行不会被覆盖', async () => {
    // 上一条用例走的是「事务内复查发现已变」这条捷径。这条走的是**另一条**：
    // 事务内复查仍读到公开种子，但真正发 UPDATE 前对方刚好提交。
    //
    // 复现方式：给门禁一个会话，它在第一次 `update()` 之前先让「另一实例」把密码
    // 改成私有值 —— 于是 `WHERE username = 'admin' AND password IN (公开摘要们)`
    // 命中 0 行。这正是那句话存在的理由：换成「按 id 直接写」会静默盖掉别人刚
    // 设好的密码，而这里会回滚、复查、返回 `preserved`。
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    const RACING_PASSWORD = 'committed-by-another-instance'
    let injected = false

    const racing = {
      manager: () => harness.connection.manager(),
      transaction: <T>(fn: (session: DbSession) => Promise<T>) => harness.connection.transaction(
        async (session) => fn({
          query: (text, params) => session.query(text, params),
          manager: () => raceBeforeUpdate(session.manager()),
        }),
      ),
      persist: async (): Promise<void> => {},
    }

    function raceBeforeUpdate(manager: EntityManager): EntityManager {
      return new Proxy(manager, {
        get(target, property, receiver) {
          if (property !== 'getRepository') {
            const value = Reflect.get(target, property, receiver) as unknown
            return typeof value === 'function' ? value.bind(target) : value
          }
          return (entity: never) => {
            const repository = target.getRepository(entity)
            return new Proxy(repository, {
              get(repoTarget, repoProperty, repoReceiver) {
                if (repoProperty === 'update' && !injected) {
                  return async (criteria: never, partial: never) => {
                    injected = true
                    await target.getRepository(entity).update(
                      { username: 'admin' } as never,
                      { password: RACING_PASSWORD } as never,
                    )
                    return repoTarget.update(criteria, partial)
                  }
                }
                const value = Reflect.get(repoTarget, repoProperty, repoReceiver) as unknown
                return typeof value === 'function' ? value.bind(repoTarget) : value
              },
            })
          }
        },
      })
    }

    await expect(ensureBootstrapAdminPassword(racing, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, {
      hasher: { hash: async () => 'loser-would-have-written-this' },
    })).resolves.toBe('preserved')

    expect(injected).toBe(true)
    expect(await readPassword(harness.connection)).toBe(RACING_PASSWORD)
  })
})
