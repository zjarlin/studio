import type { OrmSession } from '@zjarlin/tgm-ext/backend'
import { nowUtcText } from '@zjarlin/date-kit/shared'
import type { SystemAuthDbConnection } from './connection.ts'
import { DEFAULT_ADMIN_USERNAME } from './password.ts'
import type { PasswordHasher } from './types.ts'

/**
 * `system_users` 的模型名（`tgm-ext` 的 `modelNamed()` 口径）。
 *
 * 用模型名而不是 import 实体常量：本模块只需要「名字 + 属性」，模型注册是宿主
 * `registerGrmModels()` 的责任。名字打错会在第一次查询时报
 * `tgm-ext: 没有名为 "SystemUser" 的模型` 并列出已注册清单 —— 可诊断的失败。
 */
const USER_MODEL = 'SystemUser'

/** 历史迁移中出现过的、可被公开发布文档推导出的管理员摘要。 */
export const PUBLIC_ADMIN_PASSWORD_HASHES = Object.freeze([
  // PostgreSQL 初始管理员和 SQLite 首版初始管理员使用过该摘要。
  '$2b$12$O9uSnHxDZ3wjHayYW/.an.fUwXMV1U6JlUReMv5FtbeIKj.a83lBO',
  // SQLite 修复迁移把首版摘要替换成了可公开登录的 admin123 摘要。
  '$2b$12$ZjTOHLtiRvT6F.r6nR2Q4.tl8clP8qqS28hktEohS3T0.PuK/zVeG',
] as const)

export type BootstrapAdminResult = 'preserved' | 'replaced'

/**
 * 门禁只读这两项配置。
 *
 * `ADMIN_USERNAME` 缺席时按 {@link DEFAULT_ADMIN_USERNAME}（`admin`）找行 ——
 * 老部署的行为逐字不变，改名后的部署只需在 `.env` 里多写一行。
 */
export interface BootstrapConfig {
  readonly ADMIN_BOOTSTRAP_PASSWORD?: string | undefined
  readonly ADMIN_USERNAME?: string | undefined
}

/** 本次启动认定的管理员登录名（空串 / 全空白一律按缺省处理）。 */
export function adminUsernameOf(config: BootstrapConfig): string {
  const configured = config.ADMIN_USERNAME?.trim() ?? ''
  return configured.length === 0 ? DEFAULT_ADMIN_USERNAME : configured
}

/**
 * 本模块需要的连接表面。
 *
 * **只有三项**：启动门禁是纯读写两列，没有任何需要手写 SQL 的地方。收窄到这三项
 * 而不是整个 `Db`，是为了让「顺手再建一个模型」在这份签名上直接编译不过。
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queries` / `queriesIn` | 事务外 / 事务内读管理员那两列（同一个投影，两处都要） |
 * | `transaction` | 「事务内再读一次 → 按条件写」两步必须在同一条连接上 |
 * | `updatesIn` | 乐观锁 `where username = 'admin' and password in (公开摘要…)` |
 */
type BootstrapDatabase = Pick<SystemAuthDbConnection, 'queries' | 'queriesIn' | 'transaction' | 'updatesIn'>

/**
 * 落盘端口（sql.js 用）。
 *
 * `tgm-ext` 的 `DbConnection` **没有** `persist()`：内存库句柄归宿主持有
 * （`DbConnectOptions.sqlJsDatabase`），`sqljsDriver.close()` 是空实现。所以
 * 「事务提交后把字节写回文件」只能由宿主提供 —— 这里只声明「有一个可选的落盘动作」。
 *
 * 为什么不给 `tgm-ext` 加 `persist()`：那会让一个纯 ORM 端口知道「文件在哪」，
 * 而浏览器形态根本没有文件（它把字节存 IndexedDB，走的是另一条注入路径）。
 * 与 `platform-db` 的 `persistWriter` 是同一条结论，只是那一份在 TypeORM 连接上。
 */
type PersistPort = (() => Promise<void>) | undefined

interface AdminPasswordRow {
  readonly id: unknown
  readonly password: string | null
}

interface BootstrapDependencies {
  /**
   * 摘要端口。**必须注入**：本包里没有 `Bun.password`（会打进浏览器产物），
   * 而启动门禁是宿主进程独有能力 —— 由 `backend-ts` 装配时传入。
   */
  readonly hasher: PasswordHasher
  /**
   * 事务提交后的落盘动作（只有 sql.js 形态需要）。
   *
   * 迁移前这里读的是 `platform-db` 的 `DbConnection.persist?`；换成 `tgm-ext` 之后
   * 连接上没有那一项，所以改成**显式注入**。不注入就是「不落盘」，与 PostgreSQL
   * 形态逐字相同的行为。
   */
  readonly persist?: PersistPort
}

/**
 * 仅替换仍处于公开种子状态的 admin 密码。
 * 已有管理员密码不会被启动参数覆盖；需要初始化时，参数必须满足统一密码策略。
 */
export async function ensureBootstrapAdminPassword(
  db: BootstrapDatabase,
  config: BootstrapConfig,
  dependencies: BootstrapDependencies,
): Promise<BootstrapAdminResult> {
  const adminUsername = adminUsernameOf(config)
  const admin = await findAdmin(db, adminUsername)
  if (!isPublicPassword(admin.password)) {
    return 'preserved'
  }

  const bootstrapPassword = config.ADMIN_BOOTSTRAP_PASSWORD?.trim() ?? ''
  validateBootstrapPassword(bootstrapPassword)
  const encoded = await dependencies.hasher.hash(bootstrapPassword)

  const affected = await db.transaction(async (session) => {
    // 事务内再读一次，避免等待 hash 期间另一实例已经完成替换。
    const current = await findAdminIn(db, adminUsername, session)
    if (current === undefined) {
      throw new Error('管理员账号不存在，拒绝启动')
    }
    if (!isPublicPassword(current.password)) {
      return 0
    }
    // `where username = 'admin'` + `whereIn password (公开摘要们)` 是**乐观锁**：
    // 「读到的还是公开种子」与「写进去时还是公开种子」之间若被别人改过，
    // 这条 UPDATE 的命中数就是 0，调用方随后复查并拒绝启动。
    // 换成「按 id 直接写」会静默覆盖别人刚设好的密码 ——
    // `tests/bootstrap-password.test.ts` 最后一条用例专门钉这个竞争窗口。
    return await db
      .updatesIn(session, USER_MODEL)
      .where({ username: adminUsername })
      .whereIn('password', [...PUBLIC_ADMIN_PASSWORD_HASHES])
      .set({ password: encoded, updateTime: nowUtcText() })
  })

  if (affected === 0) {
    const latest = await findAdmin(db, adminUsername)
    if (!isPublicPassword(latest.password)) {
      return 'preserved'
    }
    throw new Error('管理员公开种子密码未被替换，拒绝启动')
  }

  // PostgreSQL 不需要额外持久化；sql.js 的内存库要靠这一句导出字节。
  // 保留显式门禁语义：调用方（宿主）注入的动作在这里只跑一次。
  await dependencies.persist?.()
  return 'replaced'
}

async function findAdmin(
  db: BootstrapDatabase,
  adminUsername: string,
): Promise<Required<Pick<AdminPasswordRow, 'password'>> & AdminPasswordRow> {
  const row = await findAdminIn(db, adminUsername)
  if (row === undefined) {
    // 文案带上登录名：改名后最常见的现场事故就是 `.env` 改了、库没改（或反过来），
    // 旧文案只说「管理员账号不存在」，看起来像库坏了。
    throw new Error(`管理员账号不存在，拒绝启动（当前管理员登录名：${adminUsername}）`)
  }
  return row
}

/**
 * 读管理员那两列（`id` + `password`）。
 *
 * 只取两列：这是启动门禁，读全行没有意义，而 `system_users` 有 25 列。
 * 给了 `session` 就把语句落在该事务的会话上（门禁的第二次读），否则走池。
 *
 * `list()` 而不是 `get()`：判据端口的形状是「条件 + 可选排序」，取一行是
 * `list()` 之后取 `[0]`（`queries()` 没有单行入口，也不该有 —— 「取一行」的
 * 语义只有调用方知道该不该在命中多行时报错）。
 *
 * `password` 在库里可空，`?? ''` 把 `null` 收敛成空串：空摘要不可能命中
 * `PUBLIC_ADMIN_PASSWORD_HASHES`，于是「密码列为空」自然落在 `preserved` 分支上，
 * 不必额外判一次。
 */
async function findAdminIn(
  db: BootstrapDatabase,
  adminUsername: string,
  session?: OrmSession,
): Promise<(Required<Pick<AdminPasswordRow, 'password'>> & AdminPasswordRow) | undefined> {
  const properties: readonly string[] = ['id', 'password']
  const filters = [{ kind: 'equals', property: 'username', value: adminUsername }] as const
  const rows = session === undefined
    ? await db.queries<AdminPasswordRow>(USER_MODEL, properties).list({ filters: [...filters] })
    : await db.queriesIn<AdminPasswordRow>(session, USER_MODEL, properties).list({ filters: [...filters] })
  const row = rows[0]
  return row === undefined ? undefined : { ...row, password: row.password ?? '' }
}

function isPublicPassword(password: string | null): boolean {
  return password !== null && (PUBLIC_ADMIN_PASSWORD_HASHES as readonly string[]).includes(password)
}

function validateBootstrapPassword(password: string): void {
  if (password.length === 0) {
    throw new Error('管理员仍使用公开种子密码，必须通过 ADMIN_BOOTSTRAP_PASSWORD 提供私有初始密码')
  }
  // 上限是 **72 个 UTF-8 字节**，不是字符数，也不是 16。
  // Kotlin 的 `AdministratorAccountChange` 写的是
  // `require(this.password.encodeToByteArray().size in 6..72)`，而 72 正是
  // BCrypt 的输入上限：超过它的部分会被实现静默忽略，等于「设了 80 位口令，
  // 实际只有前 72 字节有效」。按字符数算则会放过 24 个汉字的 72 字节口令，
  // 也会错杀 17 位 ASCII 的合法口令 —— 旧实现正是后者，17 字符直接被拒。
  const byteLength = new TextEncoder().encode(password).length
  if (byteLength < 6 || byteLength > 72) {
    throw new Error('管理员初始密码长度必须为 6 至 72 个 UTF-8 字节')
  }
  if (password === 'admin123') {
    throw new Error('管理员初始密码不能使用公开种子密码')
  }
}

// 导出数据库结构便于类型层确认生产连接可满足门禁输入。
export type BootstrapPasswordDatabase = BootstrapDatabase

/**
 * `updateTime` 的字面量：`yyyy-MM-dd HH:mm:ss` 的本地墙钟文本。
 *
 * 不用 SQL 的 `CURRENT_TIMESTAMP`：`pg` 读回时给的是带时区的 `Date`，而本仓所有
 * 时间列都是「不带时区的墙钟文本」；用同一个函数生成，写进去与读回来逐字相同。
 */
