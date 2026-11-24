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

/**
 * 一次写入失败的**三类结局**。
 *
 * 与 `platform-db/shared` 的 `DbWriteFailure` 是同一条判据的两个词表
 * （那边是 `'conflict' | 'rejected'`）：这里多一个 `'reference'`，因为
 * PostgreSQL 的 `23503`（违反外键）在领域上有独立含义 —— 「关联资源不存在或仍被
 * 使用」既不该报 409 也不该报 500，它是**调用方的输入**问题。
 */
export type DbWriteFailure = 'conflict' | 'reference' | 'rejected'

/**
 * 把「一次写操作为什么失败」判出来，**穿过 `transaction()` 的翻译层**。
 *
 * ## 为什么不能直接用 `platform-db/shared` 的 `classifyDbWriteFailure()`
 *
 * 实测（`okm252`，Bun 1.4.2，`grm-db/.probe/err-shape.ts`）两种方言的唯一冲突：
 *
 * | 场景 | 抛出的对象 | `classifyDbWriteFailure()` |
 * | --- | --- | --- |
 * | sql.js（**任何**情形） | `Error`，`code: "SQLITE_CONSTRAINT_PRIMARYKEY"`，文案 `UNIQUE constraint failed: …` | `conflict`（走文案那一支） |
 * | PG 池上（不经事务） | `pg` 的 `DatabaseError`，`code: "23505"` | `conflict`（走 SQLSTATE 那一支） |
 * | **PG 事务内** | `DatabaseConflictError`，`code: undefined`，`cause.code: "23505"` | **`rejected`** ← |
 *
 * 第三行是关键：`db.transaction()` 在边界上翻译一次（`classifyDatabaseError()`，
 * 见 `index.ts` 的 `transaction()` 注释），于是上层看到的是一个**没有 `code`** 的
 * `DatabaseConflictError`，文案是中文的「资源已存在」。而
 * `classifyDbWriteFailure()` 只看 `driverError` / `code` / `errno` / 英文
 * `/constraint failed/i`，三样都拿不到 → 判成 `rejected`。
 *
 * 症状是**只在事务里**的唯一冲突变成 500（同步的非事务写仍是 409）——
 * 而运行期 CRUD 的 `create` / `update` 全在事务里，所以那个包迁过来之后
 * 「重复主键」会从 409 变成 500。这条判据必须在本包收口：翻译是这里做的，
 * 反翻译也只能在这里做。
 *
 * ## 顺序：先看领域类型，再看 `cause`
 *
 * `DatabaseConflictError` 是**本包**抛的，身份判定最准（不依赖上下游对文案的约定）。
 * 之后再看 `cause` 的 `code` —— 那是「别的路径把原生错误包了一层」的情形。
 */
export function classifyDbWriteFailureOf(error: unknown): DbWriteFailure {
  if (error instanceof DatabaseConflictError) return 'conflict'
  if (error instanceof DatabaseReferenceError) return 'reference'
  if (typeof error !== 'object' || error === null) return 'rejected'
  const candidate = error as {
    code?: unknown
    errno?: unknown
    message?: unknown
    cause?: { code?: unknown; errno?: unknown; message?: unknown }
    driverError?: { code?: unknown; errno?: unknown; message?: unknown }
  }
  const code = String(candidate.driverError?.code ?? candidate.code ?? candidate.cause?.code ?? '')
  // PostgreSQL: 23xxx = integrity constraint violation。
  if (code === '23503') return 'reference'
  if (code.startsWith('23')) return 'conflict'
  // node-sqlite3 及同类绑定: 19 = SQLITE_CONSTRAINT。
  if (
    code === '19'
    || candidate.errno === 19
    || candidate.driverError?.errno === 19
    || candidate.cause?.errno === 19
  ) {
    return 'conflict'
  }
  // sql.js 没有可用的码（`SQLITE_CONSTRAINT_PRIMARYKEY` 这个串不在上面的词表里），
  // 只能读文案 —— 实测两种方言的文案与 `platform-db` 那条判据同一份。
  const message = String(
    candidate.driverError?.message ?? candidate.cause?.message ?? candidate.message ?? '',
  )
  if (/SQLITE_CONSTRAINT/i.test(String(candidate.code)) || /constraint failed/i.test(message)) {
    return 'conflict'
  }
  return 'rejected'
}
