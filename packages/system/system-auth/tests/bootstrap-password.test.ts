import { afterEach, describe, expect, test } from 'bun:test'
import type { Db, UpdatePort } from '@zjarlin/tgm-ext/backend'
import {
  ensureBootstrapAdminPassword,
  PUBLIC_ADMIN_PASSWORD_HASHES,
  type BootstrapPasswordDatabase,
} from '../backend/bootstrap-password.ts'
import { type AuthDatabase, openAuthSqlite, query } from './support/database.ts'

/**
 * 门禁测试跑在**真 sql.js**上（经 ts-grm），不再是「记录 SQL 文本的假库」。
 *
 * 换掉假库的原因：门禁的写入是 `db.updatesIn(...).set(...)`，SQL 由共享端口生成。
 * 假库要么把生成的 SQL 抄一遍再断言它等于自己（什么也证明不了），要么就得假装
 * 理解 `WHERE … IN (...)` —— 而真正会出错的恰恰是这些：`IN` 的参数展开、
 * 受影响行数的取值、`updateTime` 写成了 `Date` 而不是墙钟文本。
 *
 * 只建最小的四列：门禁只读 `id` + `password`、只写 `password` + `update_time`。
 * 其余列不建也不会让任何语句报错（读侧是显式投影，不是 `SELECT *`）——
 * 一旦有人把门禁改成读整行，这里会立刻以 `no such column` 炸掉，这正是想要的信号。
 *
 * ## 为什么这一份的夹具比 `database-repository.test.ts` 的小
 *
 * 那个文件建了九张表（要验菜单树与三张边表）。门禁只碰 `system_users`，其余八张表
 * 在这里建了也用不上 —— 但**描述符必须全注册**：`splitModelsOfDescriptors()` 是
 * 装配层的同一条路径，少注册一张会让「生产上注册了、用例里没注册」这类差异藏起来。
 * 所以表可以少建，描述符清单与那个文件共用同一份。
 */

const opened: AuthDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 夹具：真 `Db` + 一行 admin。
 *
 * `persist` 在门禁签名上是**显式注入**的可选端口（`tgm-ext` 的连接没有
 * `persist()`，理由见 `backend/bootstrap-password.ts` 的 `PersistPort`），
 * 所以这里不需要像迁移前那样「包一层真连接只替换 persist」——
 * 直接给一个计数器就够了。
 */
interface Harness {
  readonly database: AuthDatabase
  readonly db: BootstrapPasswordDatabase
  /**
   * 记一次落盘。
   *
   * 做成方法而**不是**让 `run()` 持有一个闭包变量：计数器必须与 harness 同寿命，
   * 而 harness 在乐观锁那条用例里会被换掉连接（`{ ...harness, db: racing }`）——
   * 展开会复制 `persisted` 这个**函数引用**，于是两边数的是同一份状态。
   * 若改成两个对象各持一个 `let`，那条用例的「命中 0 行 → preserved」就会
   * 静默读到一个永远为 0 的计数器。
   */
  markPersisted(): void
  persistedCount(): number
}

async function openHarness(seedPassword: string, username = 'admin'): Promise<Harness> {
  const database = await openAuthSqlite()
  opened.push(database)
  await query(
    database.db,
    'INSERT INTO system_users (id, create_time, username, password, update_time, status) VALUES (?, ?, ?, ?, ?, ?)',
    [1, '2026-01-01 00:00:00', username, seedPassword, '2026-01-01 00:00:00', 1],
  )

  // 只把门禁真正会读的四项交出去。收窄到 `BootstrapPasswordDatabase` 而不是整个
  // `Db`：`writes()` / `inserts()` 出现在签名上就会有人「顺手」在门禁里再写一张表。
  const db: BootstrapPasswordDatabase = {
    queries: (model, properties) => database.db.queries(model, properties),
    queriesIn: (session, model, properties) => database.db.queriesIn(session, model, properties),
    transaction: (fn) => database.db.transaction(fn),
    updatesIn: (session, model) => database.db.updatesIn(session, model),
  }

  let persisted = 0
  return {
    database,
    db,
    markPersisted: () => {
      persisted += 1
    },
    persistedCount: () => persisted,
  }
}

/**
 * 跑一次门禁。
 *
 * `persist` 端口挂在这里而不是 `openHarness` 的返回值上：`dependencies` 是
 * `ensureBootstrapAdminPassword()` 的第三参，宿主每次启动都新建一份。
 */
async function run(
  harness: Harness,
  config: { ADMIN_BOOTSTRAP_PASSWORD?: string; ADMIN_USERNAME?: string },
  hasher: (plain: string) => Promise<string>,
): Promise<Awaited<ReturnType<typeof ensureBootstrapAdminPassword>>> {
  return await ensureBootstrapAdminPassword(harness.db, config, {
    hasher: { hash: hasher },
    persist: async () => {
      harness.markPersisted()
    },
  })
}

async function readPasswordOf(db: Db, username: string): Promise<string | null> {
  const result = await db.connection().query<{ password: string | null }>(
    'SELECT password FROM system_users WHERE username = ?',
    [username],
  )
  return result.rows[0]?.password ?? null
}

async function readPassword(db: Db): Promise<string | null> {
  return await readPasswordOf(db, 'admin')
}

async function readUpdateTime(db: Db): Promise<string | null> {
  const result = await db.connection().query<{ update_time: string | null }>(
    'SELECT update_time FROM system_users WHERE username = ?',
    ['admin'],
  )
  return result.rows[0]?.update_time ?? null
}

describe('管理员初始凭据门禁', () => {
  test('公开种子必须提供私有密码后才会替换', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    await expect(run(harness, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => 'hashed-private-password')).resolves.toBe('replaced')

    expect(await readPassword(harness.database.db)).toBe('hashed-private-password')
    // `update_time` 必须是**墙钟文本**：用 `CURRENT_TIMESTAMP` 的话，`pg` 交回来的是
    // 带时区的 `Date`，而本仓所有时间列都是「不带时区的 `yyyy-MM-dd HH:mm:ss`」。
    expect(await readUpdateTime(harness.database.db)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    // 事务已提交后必须显式落盘一次（sql.js 的字节导出）。
    expect(harness.persistedCount()).toBe(1)
  })

  test('缺少私有密码时拒绝启动且不写入', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[1])

    await expect(run(harness, {}, async () => 'unused')).rejects.toThrow('ADMIN_BOOTSTRAP_PASSWORD')

    expect(await readPassword(harness.database.db)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[1])
    expect(harness.persistedCount()).toBe(0)
  })

  test('已经修改过的管理员密码永远保持不变', async () => {
    const harness = await openHarness('already-private')

    await expect(run(harness, {
      ADMIN_BOOTSTRAP_PASSWORD: 'another-private-password',
    }, async () => 'unused')).resolves.toBe('preserved')

    expect(await readPassword(harness.database.db)).toBe('already-private')
    // 连 `update_time` 都不该动：门禁的「保留」不是「写回同样的值」。
    expect(await readUpdateTime(harness.database.db)).toBe('2026-01-01 00:00:00')
    expect(harness.persistedCount()).toBe(0)
  })

  test('拒绝公开值和不符合长度策略的私有密码', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    await expect(run(harness, { ADMIN_BOOTSTRAP_PASSWORD: 'admin123' }, async () => 'unused'))
      .rejects.toThrow('公开种子密码')
    await expect(run(harness, { ADMIN_BOOTSTRAP_PASSWORD: 'short' }, async () => 'unused'))
      .rejects.toThrow('6 至 72')

    expect(await readPassword(harness.database.db)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    expect(harness.persistedCount()).toBe(0)
  })

  test('长度上限按 UTF-8 字节算，不按字符数', async () => {
    // 24 个汉字 = 72 字节，正好在上限：Kotlin 的 `AdministratorAccountChange`
    // 判的是 `password.encodeToByteArray().size in 6..72`，这里必须同样接受。
    const accepted = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    await expect(run(accepted, {
      ADMIN_BOOTSTRAP_PASSWORD: '密'.repeat(24),
    }, async () => 'hashed-24-han')).resolves.toBe('replaced')
    expect(await readPassword(accepted.database.db)).toBe('hashed-24-han')

    // 25 个汉字 = 75 字节超限，必须拒绝。
    // 若按字符数（25 < 72）就会放过 75 字节的口令 —— 而 BCrypt 只读前 72 字节，
    // 用户以为自己设了 75 字节的强口令，实际有效部分是前 72 字节。
    //
    // 每个用例都用**新的**库：`ensureBootstrapAdminPassword()` 在摘要已经不是公开
    // 种子时会直接返回 `preserved`，复用同一份状态会让第二个断言根本没走到长度校验。
    const rejected = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    await expect(run(rejected, {
      ADMIN_BOOTSTRAP_PASSWORD: '密'.repeat(25),
    }, async () => 'unused')).rejects.toThrow('6 至 72')
    expect(await readPassword(rejected.database.db)).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    expect(rejected.persistedCount()).toBe(0)
  })

  test('哈希期间另一实例完成替换时，本实例保留新密码而不是覆盖', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])

    // `hash` 在「第一次读」之后、「开事务」之前被 await —— 这段空档正是双实例启动
    // 的真实竞争窗口。这里用它把库里的行改成另一个实例刚写好的私有摘要。
    await expect(run(harness, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => {
      await query(
        harness.database.db,
        'UPDATE system_users SET password = ? WHERE username = ?',
        ['winner-from-another-instance', 'admin'],
      )
      return 'loser-would-have-written-this'
    })).resolves.toBe('preserved')

    // 事务里再读一次时已经不是公开种子，于是提前返回 0 命中数、一条 UPDATE 都没发。
    expect(await readPassword(harness.database.db)).toBe('winner-from-another-instance')
    expect(harness.persistedCount()).toBe(0)
  })

  test('写入时的乐观锁：语句执行前密码已变，该行不会被覆盖', async () => {
    // 上一条用例走的是「事务内复查发现已变」这条捷径。这条走的是**另一条**：
    // 事务内复查仍读到公开种子，但真正发 UPDATE 前对方刚好提交。
    //
    // 复现方式：给门禁一个连接，它在第一次 `updatesIn(...).set(...)` 之前先让
    // 「另一实例」把密码改成私有值 —— 于是 `where username = 'admin' and
    // password in (公开摘要们)` 命中 0 行。这正是那两条条件存在的理由：换成
    // 「按 id 直接写」会静默盖掉别人刚设好的密码，而这里会回滚、复查、返回 `preserved`。
    //
    // 注入点是 `updatesIn` 而不是 TypeORM 的 `getRepository()`：端口是按描述符
    // 造出来的对象，包一层就能在 `set()` 之前插入那次竞争写 —— 比迁移前用
    // `Proxy` 拦 `manager.getRepository().update` 直接得多，也正是「端口是可替换的
    // 一小块」这件事带来的好处。
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    const RACING_PASSWORD = 'committed-by-another-instance'
    let injected = false

    /**
     * 把「在任何一条 `set()` 之前先让另一实例写一次」包在端口外面。
     *
     * 递归包住 `where` / `whereIn`（它们都返回新端口），只在 `set` 上动手 ——
     * 这正是端口的形状带来的好处：迁移前要 `Proxy` 拦
     * `manager.getRepository(entity).update`，现在只需要替换一个小对象。
     */
    const intercept = (target: UpdatePort): UpdatePort => ({
      where: (match) => intercept(target.where(match)),
      whereIn: (property, values) => intercept(target.whereIn(property, values)),
      // `returning()` 是端口后来加的一位（运行期 CRUD 的 `update` 响应体要读回这一批行）。
      // 门禁这条路径不用它，但**必须转发**：不写就编译不过，随便回一个空数组则会让
      // 将来某个借这条 `intercept` 的用例静默拿不到行。
      returning: async (values, properties) => await target.returning(values, properties),
      set: async (values) => {
        if (!injected) {
          injected = true
          await query(
            harness.database.db,
            'UPDATE system_users SET password = ? WHERE username = ?',
            [RACING_PASSWORD, 'admin'],
          )
        }
        return await target.set(values)
      },
    })

    const racing: BootstrapPasswordDatabase = {
      queries: (model, properties) => harness.database.db.queries(model, properties),
      queriesIn: (session, model, properties) => harness.database.db.queriesIn(session, model, properties),
      transaction: (fn) => harness.database.db.transaction(fn),
      updatesIn: (session, model) => intercept(harness.database.db.updatesIn(session, model)),
    }

    await expect(run({
      ...harness,
      db: racing,
    }, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => 'loser-would-have-written-this')).resolves.toBe('preserved')

    expect(injected).toBe(true)
    expect(await readPassword(harness.database.db)).toBe(RACING_PASSWORD)
  })

  // ── 管理员登录名可配置（2026-12-06 生产改名 admin → zjarlin）─────────────
  //
  // 这一组钉的是「改库之后服务能不能起来」这件事本身：门禁原先按常量 `'admin'`
  // 找行，改名之后查不到就抛「管理员账号不存在，拒绝启动」—— 构建与类型全绿，
  // 只有真启动才会现形。所以用例必须同时覆盖「新名字找得到」与「旧名字找不到时
  // 报错文案带上当前登录名」两条。
  test('ADMIN_USERNAME 指向改名后的管理员：门禁按新名字读行', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0], 'zjarlin')

    await expect(run(harness, {
      ADMIN_USERNAME: 'zjarlin',
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => 'hashed-private-password')).resolves.toBe('replaced')

    // 写进去的是**这一行**，不是「碰巧也叫 admin 的另一行」。
    expect(await readPasswordOf(harness.database.db, 'zjarlin')).toBe('hashed-private-password')
  })

  test('ADMIN_USERNAME 改名之后库还是 admin：拒绝启动，且文案点名当前登录名', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[0], 'admin')

    await expect(run(harness, {
      ADMIN_USERNAME: 'zjarlin',
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => 'unused')).rejects.toThrow('zjarlin')

    expect(await readPasswordOf(harness.database.db, 'admin')).toBe(PUBLIC_ADMIN_PASSWORD_HASHES[0])
    expect(harness.persistedCount()).toBe(0)
  })

  test('ADMIN_USERNAME 缺席时按 admin 走（历史部署行为不变）', async () => {
    const harness = await openHarness(PUBLIC_ADMIN_PASSWORD_HASHES[1], 'admin')

    await expect(run(harness, {
      ADMIN_BOOTSTRAP_PASSWORD: 'private-pass-2026',
    }, async () => 'hashed-private-password')).resolves.toBe('replaced')

    expect(await readPasswordOf(harness.database.db, 'admin')).toBe('hashed-private-password')
  })
})
