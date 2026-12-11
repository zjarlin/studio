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
 * 与 `./vocabulary.ts` 的 `DbWriteFailure` 是同一条判据的两个词表
 * （那边是 `'conflict' | 'rejected'`）：这里多一个 `'reference'`，因为
 * PostgreSQL 的 `23503`（违反外键）在领域上有独立含义 —— 「关联资源不存在或仍被
 * 使用」既不该报 409 也不该报 500，它是**调用方的输入**问题。
 */
export type DbWriteFailure = 'conflict' | 'reference' | 'rejected'

/**
 * 「库里的守卫拒绝了这次操作」的 SQLSTATE / 错误码。
 *
 * ## 为什么它必须自成一体（三个实现三个答案，实测）
 *
 * 本仓的 DDL 里有**守卫触发器**：发布后的规则版本不许再改
 * （`iot_rule_version`、`iot_model_document`）。同一件事在三种实现上：
 *
 * | 实现 | 拒绝方式 | 抛出 | 修前的答案 |
 * | --- | --- | --- | --- |
 * | PostgreSQL | `plpgsql RAISE EXCEPTION` | `SQLSTATE P0001` | **500 服务器内部错误** |
 * | SQLite（迁移交付库） | `RAISE(ABORT, …)` | `SQLITE_CONSTRAINT_TRIGGER` | **409 数据约束冲突** |
 * | JVM（契约源） | 同一个 `SQLException` | P0001 | **400 数据库拒绝该操作** |
 *
 * 三行说的是同一件事，而三个答案里没有一个是对的**答案**（它们不一致这件事本身
 * 才是缺陷）。JVM 那一档（400「数据库拒绝该操作」）是本仓的契约：
 *
 * - 不是 409：`conflict` 的词义是「换个值就能过」，而守卫拒绝**没有**可换的值 ——
 *   用户要换的是**操作**（去发布一个新版本），不是某个字段；
 * - 不是 500：服务端没坏，库里明明白白地说了原因（那句话在 `message` 里）。
 *
 * 实测（`wt_fresh_probe` / `wt_imp_jvm`，同一请求各打一次）：
 *
 * ```
 * PUT  /runtime-crud/iot_rule_version/update {"id":…,"name":"zz_changed"}
 *   JVM → 400 数据库拒绝该操作
 *   TS  → 500 服务器内部错误        ← 本文要修的就是这一格
 * DELETE /runtime-crud/iot_rule_version/delete?id=…
 *   同一个分叉
 * ```
 *
 * `P0001` 是 plpgsql `RAISE EXCEPTION` 的默认码；自定义 `USING ERRCODE` 会给别的码，
 * 那种情形本仓没有（DDL 里两处守卫都用默认码），所以判据只认这两个码而不是
 * 「所有 `P0` 开头」—— `P0` 类里还有 `P0002`（no_data_found，业务上可能是 404）
 * 等，一并认成 400 会掩盖别的语义。
 */
export function isTriggerGuardCode(code: string): boolean {
  return code === 'P0001' || code === 'SQLITE_CONSTRAINT_TRIGGER'
}

/**
 * 会判成 `conflict`（409）的 sql.js / node-sqlite3 字符串码。
 *
 * 与 `vocabulary.ts` 的 `SQLITE_CONSTRAINT_CODES` 是**同一张表**，但这里刻意不 import：
 * `vocabulary.ts` 要在浏览器里跑（零运行期 import 的纯函数文件），而本文件带着领域错误类。
 * 两边各写一份的代价由用例守（`tests/errors.test.ts` 那张表把两份对齐）。
 *
 * **不含 `SQLITE_CONSTRAINT_TRIGGER`**：见 {@link isTriggerGuardCode}。
 */
const STRING_CONSTRAINT_CODES = new Set([
  'SQLITE_CONSTRAINT',
  'SQLITE_CONSTRAINT_UNIQUE',
  'SQLITE_CONSTRAINT_PRIMARYKEY',
  'SQLITE_CONSTRAINT_NOTNULL',
  'SQLITE_CONSTRAINT_FOREIGNKEY',
  'SQLITE_CONSTRAINT_CHECK',
])

/**
 * 把「一次写操作为什么失败」判出来，**穿过 `transaction()` 的翻译层**。
 *
 * ## 为什么不能直接用 `./vocabulary.ts` 的 `classifyDbWriteFailure()`
 *
 * 实测（`okm252`，Bun 1.4.2）两种方言的唯一冲突：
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
/**
 * 一次写失败是不是**调用方的输入**被库拒绝 —— 与「冲突」并列的第三档。
 *
 * ## 为什么要单独一档（缺陷，真库实测）
 *
 * 类 `23` 是完整性约束（唯一 / 外键 / 非空 / CHECK），语义词是「这份数据和库里的
 * 现状不兼容」。而 PostgreSQL 的 **`22` 类**（`data exception`）与 **`42` 类**里的
 * 对象不存在，同样是**调用方的输入**不被接受，但它们不该说「数据已存在」。
 *
 * JVM 的分档（反编译 `JdbcRuntimeCrud.transaction`，`runtime-crud-jvm.jar`）：
 *
 * ```
 * catch (SQLException) → SQLState.startsWith("23") ? 409 数据约束冲突
 *                                                  : 400 数据库拒绝该操作
 * catch (Exception)    → 500（英文栈）
 * ```
 *
 * 而 TS 迁移时只收了 `23` 类，其余落回 `rejected` → **500**。实测
 * （`wt_imp_jvm` / `wt_imp_ts`，同一批请求体各打一次，`iot_simulator` 与
 * 一份指向 `no_such_table` 的登记）：
 *
 * | 输入 | JVM | TS（修前） |
 * | --- | --- | --- |
 * | `description` 3000 字符写进 `varchar(2000)`（`22001`） | 400 数据库拒绝该操作 | **500 服务器内部错误** |
 * | `createTime: "not-a-time"`（`22007`） | 400 | **500** |
 * | `createTime: "9999-99-99 99:99:99"`（`22008`） | 400 | **500** |
 * | 登记的表在库里不存在（`42P01`） | 400 | **500** |
 *
 * 症状是「用户填错一个字，服务端说自己坏了」：前端只能弹「系统错误、请联系管理员」，
 * 而真正该做的事（把那一列改短 / 改成一个合法时间）一个字都传不出去。
 *
 * ## 为什么 `22` 类不并进 `conflict`
 *
 * `conflict` 的词义是「换个值就能过」（唯一冲突改个 code 就行）。文本超长、
 * 时间格式不对同样「改个值就能过」，但**前端给的提示不一样**：前者说
 * 「这个编码已存在」，后者必须说「这一列的内容不被接受」。词表混了，
 * 提示就只能是其中一种，另一种永远说不准。
 *
 * ## SQLite 侧为什么按文案判
 *
 * `sql.js` 没有 SQLSTATE：缺表 / 缺列都只抛 `SQLITE_ERROR` + `no such table: x`
 * 文案（`tgm-ext/tests/connection/sqljs.test.ts` 已钉住这条断言）。不认文案的话
 * 同一个「登记指向不存在的表」在 PG 上 400、在 SQLite 上 500 —— 那正是本仓
 * 反复钉过的方言分叉。
 *
 * `22` 类在 SQLite 上**不会发生**（它不校验 `varchar` 长度、不解析时间文本，
 * 一律按原样存），所以那条分支只有 PG 一侧，不构成分叉：
 * 同样的输入在 SQLite 上**成功**，在 PG 上 400，两边都没有「500」。
 *
 * ## 为什么 `42703`（缺列）也归这里
 *
 * 它同样是「登记写错的列名」。JVM 在 `Resource` 构造期就先炸成 500（Jackson 的
 * `MissingNode`），所以那一格上 JVM 与 TS 的分档**不同**（JVM 500 / TS 400）——
 * 但 JVM 那一句 500 是它自己的解析缺陷（给用户看的是英文栈），不是契约。
 * 本仓选择「说清楚这是输入问题」。
 */
export function isDbRejectionOf(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as {
    code?: unknown
    message?: unknown
    cause?: { code?: unknown; message?: unknown }
    driverError?: { code?: unknown; message?: unknown }
  }
  const code = String(candidate.driverError?.code ?? candidate.code ?? candidate.cause?.code ?? '')
  // PostgreSQL：`22` data exception（22001 文本过长 / 22003 数值越界 /
  // 22007 时间格式 / 22008 时间越界 / 22P02 非法文本表示）、
  // `42` syntax error or access rule violation（42P01 缺表 / 42703 缺列）。
  // **不含** `23`：那三档各有自己的处置（见 `classifyDbWriteFailureOf`）。
  if (/^[0-9A-Z]{5}$/.test(code)) return code.startsWith('22') || code.startsWith('42') || isTriggerGuardCode(code)
  const message = String(
    candidate.driverError?.message ?? candidate.cause?.message ?? candidate.message ?? '',
  )
  // sql.js / node-sqlite3：`SQLITE_ERROR` 只带文案。只认这两句 ——
  // `no such function` 之类是程序缺陷（写错了函数名），不能算成调用方的输入。
  return /no such table/i.test(message) || /no such column/i.test(message)
    || code === 'SQLITE_CONSTRAINT_TRIGGER'
}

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
  /**
   * sql.js / node-sqlite3 的字符串码按**精确码表**认，不用 `/SQLITE_CONSTRAINT/` 前缀。
   *
   * 前缀判据会把 `SQLITE_CONSTRAINT_TRIGGER`（`RAISE(ABORT, …)` 的码）也算成冲突 ——
   * 而那是「库里的守卫拒绝了这次操作」，语义上并不存在「换个值就能过」的解，
   * 与 PostgreSQL 的 `P0001` 是同一件事（那边 JVM 回 400，见 {@link isTriggerGuardCode}）。
   * 用前缀判，同一个守卫在 PG 上 500、在 sqlite 上 409 —— 而这个包的全部意义是
   * 「同一份登记在两种方言上给出同一份结果」。
   *
   * 只给文案的驱动（第三方绑定）仍走 `constraint failed` 兜底，但**排掉**触发器那一句：
   * SQLite 的触发器守卫文案里没有 `constraint failed`（它是 `RAISE` 的原文），
   * 所以这条兜底天然不会误伤。
   */
  const message = String(
    candidate.driverError?.message ?? candidate.cause?.message ?? candidate.message ?? '',
  )
  if (STRING_CONSTRAINT_CODES.has(String(candidate.code)) || /constraint failed/i.test(message)) {
    return 'conflict'
  }
  return 'rejected'
}
