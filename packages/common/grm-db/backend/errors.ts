/**
 * 驱动错误 → 领域错误。
 *
 * 只认 PostgreSQL 的 SQLSTATE：`sql.js` 的错误对象上没有 `code`（它抛的是
 * `Error` + 文案），所以这条翻译对 sql.js 是空操作 —— 那是有意的，
 * 不该为了让两边「看起来一样」而把 SQLite 的 `SQLITE_CONSTRAINT` 文案
 * 塞进 PG 的码表（两张码表语义不同，混用会把「唯一冲突」判成「关联不存在」）。
 *
 * 参考：https://www.postgresql.org/docs/current/errcodes-appendix.html
 */

/** 数据库凭据无效。 */
export class DatabaseAuthError extends Error {}
/** 连接不上 / 连接中断 / 连接数耗尽。 */
export class DatabaseUnavailableError extends Error {}
/** 唯一约束冲突（SQLSTATE 23505）。 */
export class DatabaseConflictError extends Error {}
/** 违反外键（SQLSTATE 23503）。 */
export class DatabaseReferenceError extends Error {}

export function classifyDatabaseError<T>(error: T): T | Error {
  if (typeof error !== 'object' || error === null) return error
  const code = 'code' in error ? (error as { code?: unknown }).code : undefined
  const options = { cause: error }

  if (code === '28P01' || code === '28000') {
    return new DatabaseAuthError('数据库凭据无效', options)
  }
  if (code === '23505') return new DatabaseConflictError('资源已存在', options)
  if (code === '23503') {
    return new DatabaseReferenceError('关联资源不存在或仍被使用', options)
  }
  if (
    [
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
      'ENOTFOUND',
      'EAI_AGAIN',
      '57P01',
      '57P02',
      '57P03',
      '53300',
    ].includes(String(code))
    || (error instanceof Error
      && /Connection terminated|connection timeout|timeout exceeded when trying to connect/i.test(error.message))
  ) {
    return new DatabaseUnavailableError('数据库暂时不可用', options)
  }
  return error
}
