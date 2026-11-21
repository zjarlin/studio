/**
 * 浏览器可安全 import 的那一半：SQL 方言名、字段类型、错误码与它们的判据。
 *
 * 这里刻意**不导出任何 TypeORM 类型**：`frontend/` 的表单要判断「这个字段能不能写」
 * 「这个值是整数吗」，它只需要语义，不需要 ORM 的类。把 TypeORM 泄漏到 shared
 * 会让浏览器产物里出现 typeorm 的 node 依赖（`fs` / `net`），构建期就炸。
 *
 * 也**禁止**写 `export *`：backend 入口的顶层 `name` / `inject` / `Config` 是 Cordis 插件元数据。
 */

/** 已实测可用的方言。`sqlite3` 需 gyp 编译、`better-sqlite3` 在 Bun 下 panic，都不在列。 */
export const DB_DIALECTS = ["postgres", "sqljs"] as const
export type DbDialect = (typeof DB_DIALECTS)[number]

export function isDbDialect(value: unknown): value is DbDialect {
  return typeof value === "string" && (DB_DIALECTS as readonly string[]).includes(value)
}

/**
 * 运行时 CRUD 的字段类型。
 *
 * 与 Avue 的表单类型（`number` / `switch` / `dynamic` …）是**两套词表**：
 * 前者是登记侧（人能改），后者是存储侧（决定参数化绑定的形状）。两者的映射在
 * `dbFieldTypeOf()`，只此一处，前端与后端都从这里取。
 */
export const DB_FIELD_TYPES = ["string", "long", "decimal", "boolean", "json", "datetime"] as const
export type DbFieldType = (typeof DB_FIELD_TYPES)[number]

export function isDbFieldType(value: unknown): value is DbFieldType {
  return typeof value === "string" && (DB_FIELD_TYPES as readonly string[]).includes(value)
}

/** Avue 的列类型 → 存储字段类型。未列出的（含空）一律 `string`，与 Kotlin 侧一致。 */
export function dbFieldTypeOf(avueType: string | undefined | null): DbFieldType {
  switch (avueType) {
    case "number":
      return "decimal"
    case "switch":
      return "boolean"
    case "dynamic":
    case "checkbox":
      return "json"
    case "datetime":
    case "date":
    case "time":
      return "datetime"
    default:
      return "string"
  }
}

/**
 * 存储字段类型 → Avue 列类型（`dbFieldTypeOf()` 的反向映射）。
 *
 * 为什么必须有这一层：`column.type` 是**渲染词表**（Avue 只认 `input` / `number` / `dynamic` …），
 * 而 `storage.type` 是**存储词表**（`string` / `long` / `decimal` …）。两者只共享
 * `datetime` 一个词，`string` / `long` / `boolean` / `json` 在 Avue 里全是**未知类型**：
 * `validateOption()` 会逐列打一条「未知字段类型」告警，列还会退回
 * `getComponent()` 的默认分支 —— 看上去能渲染，其实组件与格式化都不是登记人想要的那个。
 *
 * 登记 SQL 曾经把存储词表直接写进 `column.type`（`"type":"string","storage":{"type":"string"}`），
 * 那是登记数据缺陷而不是渲染逻辑缺陷；这里的归一化是第二道防线：只要 `storage.type` 是确定的，
 * 渲染类型就一定能算出来，不再依赖登记人手写正确。
 */
export function avueTypeOf(field: DbFieldType): string {
  switch (field) {
    // `long` / `decimal` 刻意映射成 `input` 而不是 `number`：Avue 的数字框提交 JSON number，
    // 64 位整数与高精度小数一来一回就失真（大整数直接越过 2^53）。字符串形态由
    // `canonicalLong()` / `canonicalDecimal()` 在写入侧精确校验，与既有登记口径一致。
    case "long":
    case "decimal":
      return "input"
    case "boolean":
      return "switch"
    case "json":
      return "dynamic"
    case "datetime":
      return "datetime"
    case "string":
      return "input"
  }
}

/**
 * 登记里的列类型 → 真正交给 Avue 渲染的类型。
 *
 * 只改写「明显写错词表」的三种情况，其余一律原样返回：
 *
 * 1. 没写（`undefined` / 空串）：用存储类型反推，登记人省一次手写；
 * 2. 写了**存储词表**里的词（`string` / `long` / `decimal` / `boolean` / `json`）：
 *    这些在 Avue 里全是未知类型，`validateOption()` 会逐列告警、`getComponent()` 会退回
 *    默认分支。这是登记数据缺陷（写成了 `"type":"string","storage":{"type":"string"}`），
 *    按存储类型改写；
 * 3. `datetime` 两种词表同名同义，改写与不改写结果相同。
 *
 * 合法的 Avue 类型（`textarea` / `password` / `select` / `upload` …）必须保留：它们在存储侧
 * 一律是 `string`，按存储类型反推会丢掉「用哪个组件」这条唯一信息。自定义组件注册的
 * `type` 同理，不能把它们的名字抹掉。
 */
export function avueRenderTypeOf(declared: unknown, field: DbFieldType): string {
  if (declared === undefined || declared === null || declared === "") return avueTypeOf(field)
  if (typeof declared === "string" && isDbFieldType(declared)) return avueTypeOf(field)
  return typeof declared === "string" ? declared : avueTypeOf(field)
}

/** 主键只能是这两种：`string`（UUID）或 `long`（自增序列，序列化成字符串传输）。 */
export const DB_KEY_TYPES = ["string", "long"] as const
export type DbKeyType = (typeof DB_KEY_TYPES)[number]

export function isDbKeyType(value: unknown): value is DbKeyType {
  return typeof value === "string" && (DB_KEY_TYPES as readonly string[]).includes(value)
}

/**
 * 把轻量 SQL 的 `?` 占位符换成当前方言要求的写法。
 *
 * PostgreSQL / node-pg 只认 `$1..$n`，sql.js 只认 `?`。业务 SQL 一律写 `?`，
 * 由这一个函数在边界上转换 —— 之前这段逻辑在宿主、`runtime-crud` 与每个新功能包里
 * 各有一份拷贝，第四份出现时必然有一条忘了转，症状是 PG 上 `syntax error at or near "$1"`
 * 或 sql.js 上「参数个数不符」，而两种方言的报错完全不指向同一个原因。
 *
 * 只按出现顺序编号，不解析字符串字面量：本仓的 SQL 里没有带 `?` 的字符串常量，
 * 真要出现就得改成参数化，而不是让转换器去猜引号边界。
 */
export function toDialectPlaceholders(dialect: string, sql: string): string {
  if (dialect !== "postgres") return sql
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}

/** 标识符白名单：表名/列名拼进 SQL 之前必须过这一关（参数化绑不了标识符）。 */
export const DB_IDENTIFIER_PATTERN = "[A-Za-z_][A-Za-z0-9_]*"
const IDENTIFIER_RE = new RegExp(`^${DB_IDENTIFIER_PATTERN}$`)

export function isDbIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER_RE.test(value)
}

/**
 * 写库失败的分类。
 *
 * `conflict` 对应唯一/外键/非空约束（PostgreSQL `SQLSTATE 23xxx`、SQLite `errorCode 19`），
 * 其余一律 `rejected`。**不要把两者混成 400**：前端对冲突要提示「数据已存在」并可原地改，
 * 对其它拒绝只能报错。
 */
export const DB_WRITE_FAILURES = ["conflict", "rejected"] as const
export type DbWriteFailure = (typeof DB_WRITE_FAILURES)[number]

/**
 * sql.js 的约束错误**没有错误码**。
 *
 * 实测（TypeORM 0.3.31 + sql.js 1.16，`QueryRunner.query(sql, params, true)`）：
 * 抛出的 `QueryFailedError` 上 `code` / `errno` / `driverError.code` 全是 `undefined`，
 * 唯一的信息是 `message`，形如 `UNIQUE constraint failed: u.code`。所以判据必须
 * 同时看码和文案 —— 只看码会把所有 SQLite 约束冲突都当 `rejected`（400），
 * 前端就永远提示「数据库拒绝该操作」，用户不知道是「这条记录已存在」。
 *
 * 这五个前缀覆盖 SQLite 的全部约束类别，与 PostgreSQL `23xxx` 一一对应：
 * `UNIQUE`/`PRIMARY KEY`→23505、`NOT NULL`→23502、`FOREIGN KEY`→23503、
 * `CHECK`→23514。
 */
const SQLJS_CONSTRAINT_PATTERN = /constraint failed/i

/** 判断一个驱动抛出的错误是不是约束冲突。两个方言的判据都列在这里，别在业务里各写一遍。 */
export function classifyDbWriteFailure(error: unknown): DbWriteFailure {
  const candidate = error as {
    code?: unknown
    errno?: unknown
    message?: unknown
    driverError?: { code?: unknown; errno?: unknown; message?: unknown }
  }
  const code = String(candidate?.driverError?.code ?? candidate?.code ?? "")
  // PostgreSQL: 23xxx = integrity constraint violation；node-sqlite3 及同类绑定: 19 = SQLITE_CONSTRAINT
  if (code.startsWith("23")) return "conflict"
  if (code === "19" || candidate?.errno === 19 || candidate?.driverError?.errno === 19) return "conflict"
  // sql.js 没有码，只能读文案。
  const message = String(candidate?.driverError?.message ?? candidate?.message ?? "")
  if (SQLJS_CONSTRAINT_PATTERN.test(message)) return "conflict"
  return "rejected"
}
