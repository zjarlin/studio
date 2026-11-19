import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { RuntimeConfig } from '../config.ts'
import { sqlForDialect } from '../database/sql.ts'
import { hashPassword } from './password.ts'

/** 历史迁移中出现过的、可被公开发布文档推导出的管理员摘要。 */
export const PUBLIC_ADMIN_PASSWORD_HASHES = Object.freeze([
  // PostgreSQL 初始管理员和 SQLite 首版初始管理员使用过该摘要。
  '$2b$12$O9uSnHxDZ3wjHayYW/.an.fUwXMV1U6JlUReMv5FtbeIKj.a83lBO',
  // SQLite 修复迁移把首版摘要替换成了可公开登录的 admin123 摘要。
  '$2b$12$ZjTOHLtiRvT6F.r6nR2Q4.tl8clP8qqS28hktEohS3T0.PuK/zVeG',
] as const)

export type BootstrapAdminResult = 'preserved' | 'replaced'

interface BootstrapDatabase {
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: R[]; readonly affected: number }>
  transaction<T>(fn: (session: {
    query<R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<{ readonly rows: R[]; readonly affected: number }>
  }) => Promise<T>): Promise<T>
  persist?(): Promise<void>
}

interface AdminPasswordRow {
  readonly id: number | string
  readonly password: string | null
}

interface BootstrapDependencies {
  readonly hash?: (plain: string) => Promise<string>
}

/**
 * 仅替换仍处于公开种子状态的 admin 密码。
 * 已有管理员密码不会被启动参数覆盖；需要初始化时，参数必须满足统一密码策略。
 */
export async function ensureBootstrapAdminPassword(
  db: BootstrapDatabase,
  config: Pick<RuntimeConfig, 'ADMIN_BOOTSTRAP_PASSWORD'>,
  dependencies: BootstrapDependencies = {},
): Promise<BootstrapAdminResult> {
  const admin = await findAdmin(db)
  if (!isPublicPassword(admin.password)) {
    return 'preserved'
  }

  const bootstrapPassword = config.ADMIN_BOOTSTRAP_PASSWORD?.trim() ?? ''
  validateBootstrapPassword(bootstrapPassword)
  const encoded = await (dependencies.hash ?? hashPassword)(bootstrapPassword)
  const sessionSelect = sqlForDialect(db, "SELECT id, password FROM system_users WHERE username = 'admin' LIMIT 1")
  const update = sqlForDialect(
    db,
    `UPDATE system_users
        SET password = ?, update_time = CURRENT_TIMESTAMP
      WHERE username = 'admin'
        AND password IN (?, ?)`,
  )

  const affected = await db.transaction(async (session) => {
    // 事务内再读一次，避免等待 hash 期间另一实例已经完成替换。
    const current = (await session.query<AdminPasswordRow>(sessionSelect)).rows[0]
    if (current === undefined) {
      throw new Error('管理员账号不存在，拒绝启动')
    }
    if (!isPublicPassword(current.password)) {
      return 0
    }
    return (await session.query(update, [
      encoded,
      PUBLIC_ADMIN_PASSWORD_HASHES[0],
      PUBLIC_ADMIN_PASSWORD_HASHES[1],
    ])).affected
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
  const result = await db.query<AdminPasswordRow>(
    sqlForDialect(db, "SELECT id, password FROM system_users WHERE username = 'admin' LIMIT 1"),
  )
  const row = result.rows[0]
  if (row === undefined) {
    throw new Error('管理员账号不存在，拒绝启动')
  }
  return { ...row, password: row.password ?? '' }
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
export type BootstrapPasswordDatabase = Pick<DbConnection, 'dialect' | 'query' | 'transaction' | 'persist'>
