import { affectedOf, repoOf } from '@zjarlin/entity-model/backend'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { In, type EntityManager } from 'typeorm'
import type { PasswordHasher } from './types.ts'

/** 管理员账号的登录名（`system_users.username`）。 */
const ADMIN_USERNAME = 'admin'

/**
 * `system_users` 的实体元数据名（`@zjarlin/entity-model` 的 `EntitySchema.name`）。
 *
 * 用元数据名而不是 import 实体常量：本模块只需要「名字 + 属性」，实体注册是
 * 宿主 `createApp()` 的责任。名字打错会在第一次查询时报
 * `No metadata for "SystemUser"` —— 可诊断的失败。
 */
const USER_ENTITY = 'SystemUser'
const USER_ALIAS = 'u'

/** 历史迁移中出现过的、可被公开发布文档推导出的管理员摘要。 */
export const PUBLIC_ADMIN_PASSWORD_HASHES = Object.freeze([
  // PostgreSQL 初始管理员和 SQLite 首版初始管理员使用过该摘要。
  '$2b$12$O9uSnHxDZ3wjHayYW/.an.fUwXMV1U6JlUReMv5FtbeIKj.a83lBO',
  // SQLite 修复迁移把首版摘要替换成了可公开登录的 admin123 摘要。
  '$2b$12$ZjTOHLtiRvT6F.r6nR2Q4.tl8clP8qqS28hktEohS3T0.PuK/zVeG',
] as const)

export type BootstrapAdminResult = 'preserved' | 'replaced'

/** 门禁只读这一项配置。 */
export interface BootstrapConfig {
  readonly ADMIN_BOOTSTRAP_PASSWORD?: string | undefined
}

/**
 * 本模块需要的连接表面。
 *
 * **只有实体层**（`manager` / `transaction`）：密码门禁是纯读写两列，没有任何
 * 需要手写 SQL 的地方。收窄到这三项而不是整个 `DbConnection`，是为了让「顺手
 * 再写一条 SQL」在这份签名上直接编译不过。
 */
type BootstrapDatabase = Pick<DbConnection, 'manager' | 'transaction' | 'persist'>

interface AdminPasswordRow {
  readonly id: number | string
  readonly password: string | null
}

interface BootstrapDependencies {
  /**
   * 摘要端口。**必须注入**：本包里没有 `Bun.password`（会打进浏览器产物），
   * 而启动门禁是宿主进程独有能力 —— 由 `backend-ts` 装配时传入。
   */
  readonly hasher: PasswordHasher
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
  const admin = await findAdmin(db)
  if (!isPublicPassword(admin.password)) {
    return 'preserved'
  }

  const bootstrapPassword = config.ADMIN_BOOTSTRAP_PASSWORD?.trim() ?? ''
  validateBootstrapPassword(bootstrapPassword)
  const encoded = await dependencies.hasher.hash(bootstrapPassword)

  const affected = await db.transaction(async (session) => {
    // 事务内再读一次，避免等待 hash 期间另一实例已经完成替换。
    const manager = session.manager()
    const current = await findAdminIn(manager)
    if (current === undefined) {
      throw new Error('管理员账号不存在，拒绝启动')
    }
    if (!isPublicPassword(current.password)) {
      return 0
    }
    // `WHERE username = 'admin' AND password IN (公开摘要们)` 是**乐观锁**：
    // 「读到的还是公开种子」与「写进去时还是公开种子」之间若被别人改过，
    // 这条 UPDATE 的 `affected` 就是 0，调用方随后复查并拒绝启动。
    // 换成「按 id 直接写」会静默覆盖别人刚设好的密码。
    const updated = await repoOf(manager, USER_ENTITY).update(
      { username: ADMIN_USERNAME, password: In([...PUBLIC_ADMIN_PASSWORD_HASHES]) },
      { password: encoded, updateTime: nowText() },
    )
    return affectedOf(updated)
  })

  if (affected === 0) {
    const latest = await findAdmin(db)
    if (!isPublicPassword(latest.password)) {
      return 'preserved'
    }
    throw new Error('管理员公开种子密码未被替换，拒绝启动')
  }

  // PostgreSQL 不需要额外持久化；sql.js 在事务提交时已导出，这里保留显式门禁语义。
  await db.persist?.()
  return 'replaced'
}

async function findAdmin(db: BootstrapDatabase): Promise<Required<Pick<AdminPasswordRow, 'password'>> & AdminPasswordRow> {
  const row = await findAdminIn(db.manager())
  if (row === undefined) {
    throw new Error('管理员账号不存在，拒绝启动')
  }
  return row
}

/**
 * 读管理员那两列（`id` + `password`）。
 *
 * 只取两列：这是启动门禁，读全行没有意义，而 `system_users` 有 25 列。
 * `select([])` 起手让 `addSelect` 的别名原样成为键（不加时键会变成 `u_id`）。
 */
async function findAdminIn(
  manager: EntityManager,
): Promise<(Required<Pick<AdminPasswordRow, 'password'>> & AdminPasswordRow) | undefined> {
  const row = await repoOf(manager, USER_ENTITY)
    .createQueryBuilder(USER_ALIAS)
    .select([])
    .addSelect(`${USER_ALIAS}.id`, 'id')
    .addSelect(`${USER_ALIAS}.password`, 'password')
    .where(`${USER_ALIAS}.username = :username`, { username: ADMIN_USERNAME })
    .limit(1)
    .getRawOne<AdminPasswordRow>()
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
 * `update_time` 的字面量：`yyyy-MM-dd HH:mm:ss` 的本地墙钟文本。
 *
 * 不用 SQL 的 `CURRENT_TIMESTAMP`：`pg` 读回时给的是带时区的 `Date`，而本仓所有
 * 时间列都是「不带时区的墙钟文本」；用同一个函数生成，写进去与读回来逐字相同。
 */
function nowText(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
