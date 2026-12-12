/**
 * 装配域复杂查询的方言适配与 SQL 绑定。
 *
 * 装配视图要一次拼 5~7 张表的 join（含 CASE、相关子查询、动态 IN 列表），
 * `tgm-ext` 的 `queries()` / `selects()` 只覆盖单表谓词读，表达不了这些形状；
 * `telemetry-store.ts` / `operation-execution-service.ts` 也早已走 `query()`。
 * 所以本域的做法是：**单表读写走模型/描述符端口，join 读走裸 SQL**。
 *
 * 占位符已由 `tgm-ext` 的 `rawSql` 在边界上归一（`?` / `?1` / `$1` 都接受），
 * 本文件不再自己扫描 `?`。下面这几件事仍是 schema/业务相关的口径，必须有一处
 * 统一维护，否则每加一条 SQL 就多一个分叉点：
 *
 * 1. 占位符：`SqlBindings` 给 `${b.add(value)}` 风格，产出 `?1` / `?2`；
 *    `SqlDialect.sql()` 只做兼容转交。调用方不需要知道 PG `$n` / sql.js `?` 的差别。
 * 2. 雪花号：裸 SQL 不经描述符投影，19 位列必须自己 `CAST(x AS TEXT)`；
 *    绑定值始终是十进制字符串（见 {@link SqlDialect.id}）。
 * 3. 通用方言差异（bool / ISO 时间 / JSONB cast / 雪花号）继承 `tgm-ext` 的
 *    `SqlDialect`；本类只保留装配域特有的摘要、完成时间、JSON 数值与 epoch 毫秒。
 *
 * 另：布尔列用 `TRUE` / `FALSE` 字面量（`archived = FALSE`），不绑定 JS boolean ——
 * sql.js 的 `prepare/bind` 不认 boolean。
 */
import { SqlDialect as TgrmSqlDialect, type Db, type Dialect } from '@zjarlin/tgm-ext/backend'

/** 只需要知道连接策略；不收 `query` 是为了让适配层不碰执行。 */
export type SqlDialectConnection = Pick<Db, 'connection'>

/**
 * 一条正在拼的 SQL 的参数表。
 *
 * `add()` 返回**方言中立的编号占位符**（`?1` / `?2`），直接插进模板字符串；
 * `many()` 用来生成 `IN (?1, ?2, ?3)` 这样的列表。两者都按调用顺序编号，
 * 同一个片段可以重复使用而不重复绑定。
 *
 * 同一条 SQL 只能用一个绑定器；跨查询复用会让后一条的参数表带上前一条的值。
 */
export class SqlBindings {
  private readonly values: unknown[] = []

  add(value: unknown): string {
    this.values.push(value)
    // 编号占位：同一个值在 SQL 里出现两次时只绑一次，`rawSql` 负责按方言展开。
    return `?${this.values.length}`
  }

  many(values: readonly unknown[]): string {
    return values.map((value) => this.add(value)).join(', ')
  }

  get bindings(): readonly unknown[] {
    return [...this.values]
  }
}

/**
 * 装配域唯一允许读方言的地方。
 *
 * 构造很便宜：`Db.connection()` 自身惰性建池并缓存，这里只取方言名。
 * `${b.add(...)}` 产出编号占位符，整段 SQL 模板也统一写 `?1` / `?2`；
 * `rawSql` / `db.query` 在边界上按连接归一，功能包不再自己换算 `$n` 或 `?`。
 */
export class SqlDialect extends TgrmSqlDialect {
  constructor(db: SqlDialectConnection) {
    super(() => db.connection().dialect)
  }

  get name(): Dialect {
    return this.dialect
  }

  /** 新建一条 SQL 的参数表。 */
  bindings(): SqlBindings {
    return new SqlBindings()
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  sql(statement: string): string {
    return statement
  }

  /** 操作幂等摘要的 SQL 表达式：PG 用 jsonb 规范化后的 md5，SQLite 用绑定好的 JS 摘要。 */
  digestExpr(param: string): string {
    return this.isSqlite ? param : `md5(${param}::jsonb::text)`
  }

  /** 终态完成时间：PG 用库侧 `now()`，SQLite 用参数化毫秒。 */
  completedAtExpr(): string {
    return this.isSqlite ? '?' : 'now()'
  }

  /** 与 {@link completedAtExpr} 配套的参数顺序。 */
  completedAtParams(millis: number): readonly unknown[] {
    return this.isSqlite ? [millis] : []
  }

  /** Kotlin `Connection.numericValueSql`：仅数值 JSON 参与 min/max/avg。 */
  numericValueSql(alias: string): string {
    if (this.isSqlite) {
      return `CASE WHEN json_valid(${alias}.value) AND json_type(${alias}.value) IN ('integer','real') `
        + `THEN CAST(json_extract(${alias}.value,'$') AS REAL) END`
    }
    return `CASE WHEN jsonb_typeof(${alias}.value)='number' THEN (${alias}.value #>> '{}')::double precision END`
  }

  /** Kotlin `Connection.epochMillisSql`：分桶起点按 UTC 毫秒，跨方言一致。 */
  epochMillisSql(alias: string, column: string): string {
    const value = `${alias}.${column}`
    if (this.isSqlite) {
      return `CASE WHEN typeof(${value})='text' THEN CAST(ROUND((julianday(${value}) - 2440587.5) * 86400000) AS INTEGER) `
        + `ELSE CAST(${value} AS INTEGER) END`
    }
    return `(extract(epoch from ${value}) * 1000)::bigint`
  }
}

/** 从连接取一个方言适配器。 */
export function dialectOf(db: SqlDialectConnection): SqlDialect {
  return new SqlDialect(db)
}

/** 从连接取一个空的参数表。`connection()` 只构造连接资源，不会连库。 */
export function bindingsOf(db: SqlDialectConnection): SqlBindings {
  return dialectOf(db).bindings()
}
