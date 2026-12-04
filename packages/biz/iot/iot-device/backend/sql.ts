/**
 * 装配域复杂查询的方言适配与 SQL 绑定。
 *
 * 装配视图要一次拼 5~7 张表的 join（含 CASE、相关子查询、动态 IN 列表），
 * `grm-db` 的 `queries()` / `selects()` 只覆盖单表谓词读，表达不了这些形状；
 * `telemetry-store.ts` / `operation-execution-service.ts` 也早已走 `query()`。
 * 所以本域的做法是：**单表读写走模型/描述符端口，join 读走裸 SQL**。
 *
 * 裸 SQL 不需要自己实现一整套方言翻译，但下面这几件事**必须**有一处统一口径，
 * 否则每加一条 SQL 就多一个分叉点：
 *
 * 1. 占位符：`SqlBindings` 给 `${b.add(value)}` 风格，`SqlDialect.sql()` 给
 *    先写 `?` 再整体改写的风格；两者都从同一条连接取占位符策略（PG `$n` /
 *    sql.js `?`）。`?` 改写会跳过单引号里的文本，不会误伤 `'a?b'`。
 * 2. 雪花号：裸 SQL 不经描述符投影，19 位列必须自己 `CAST(x AS TEXT)`；
 *    绑定值始终是十进制字符串（见 {@link SqlDialect.id}）。
 * 3. 方言差异：bool / ISO 时间 / JSONB cast / 摘要表达式 / 完成时间 / JSON 数值
 *    与 epoch 毫秒的取法，全部收进 {@link SqlDialect}，调用点只写一次。
 *
 * 另：布尔列用 `TRUE` / `FALSE` 字面量（`archived = FALSE`），不绑定 JS boolean ——
 * sql.js 的 `prepare/bind` 不认 boolean。
 */
import { placeholderOf, type Db, type DbDialect } from '@zjarlin/grm-db/backend'

/** 只需要知道连接策略；不收 `query` 是为了让适配层不碰执行。 */
export type SqlDialectConnection = Pick<Db, 'connection'>

/**
 * 一条正在拼的 SQL 的参数表。
 *
 * `add()` 返回**已经带方言占位符的片段**，直接插进模板字符串；`many()` 用来
 * 生成 `IN (?, ?, ?)` 这样的列表。两者都按调用顺序编号，所以模板里出现的次序
 * 就是 `bindings` 的次序 —— 不允许先 add 后拼到 SQL 前面去。
 *
 * 同一条 SQL 只能用一个绑定器；跨查询复用会让后一条的参数表带上前一条的值。
 */
export class SqlBindings {
  private readonly values: unknown[] = []

  constructor(private readonly style: ReturnType<Db['connection']>['placeholder']) {}

  add(value: unknown): string {
    this.values.push(value)
    return placeholderOf(this.style, this.values.length)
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
 * 构造很便宜：`Db.connection()` 自身惰性建池并缓存，这里只取策略与方言名。
 * 两个表达式风格并存是有意的 —— `${b.add(...)}` 适合逐条拼参数，`?` + 参数数组
 * 适合整段 SQL 模板（采集写侧）；它们共用 {@link placeholderOf}，不再各写一套正则。
 */
export class SqlDialect {
  constructor(private readonly db: SqlDialectConnection) {}

  get name(): DbDialect {
    return this.db.connection().dialect
  }

  get isSqlite(): boolean {
    return this.name === 'sqlite'
  }

  /** 新建一条 SQL 的参数表。 */
  bindings(): SqlBindings {
    return new SqlBindings(this.db.connection().placeholder)
  }

  /** 把 `?` 占位符整体改写成当前连接的风格，跳过单引号里的文本。 */
  sql(statement: string): string {
    const style = this.db.connection().placeholder
    if (style === 'positional') return statement
    let index = 0
    let out = ''
    let quoted = false
    for (let at = 0; at < statement.length; at += 1) {
      const char = statement[at]
      if (char === "'") {
        // SQL 里的 `''` 是转义后的单引号，不是串的结束。
        if (quoted && statement[at + 1] === "'") {
          out += "''"
          at += 1
          continue
        }
        quoted = !quoted
        out += char
        continue
      }
      out += char === '?' && !quoted ? placeholderOf(style, ++index) : char
    }
    return out
  }

  /** SQLite 的 `prepare/bind` 不认 boolean；PG 保持原生布尔。 */
  bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  /** PG 时间列是 timestamptz、sql.js 存毫秒整数。 */
  timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  /** 雪花号始终以十进制字符串绑定，避免 sql.js 先把 19 位数舍成 double。 */
  id(value: string): string {
    return value
  }

  /**
   * 雪花号列的等值谓词。
   *
   * PG 侧写 `col = $n::bigint`：参数显式 cast 成 bigint，列上的 B-tree 索引可用。
   * 旧的 `CAST(col AS TEXT) = $n` 对**列**做了函数变换，PG 会放弃索引 ——
   * `iot_aggregate_telemetry(device_node_id, sampled_at DESC)` 这类索引等于白建。
   * SQLite 侧保留 `CAST(col AS TEXT) = ?`：sql.js 的 prepare/bind 不认 bigint，
   * 绑十进制字符串再按文本比较才是两种方言都验证过的口径。
   *
   * 非十进制的值生成恒假谓词：老写法 `CAST(col AS TEXT) = 'abc'` 是 0 行，
   * 直接换成 `col = 'abc'::bigint` 会让 PG 抛「invalid input syntax」，把 400 变 500。
   */
  idEquals(column: string, value: string, b: SqlBindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(this.id(value))
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} = ${placeholder}::bigint`
  }

  /**
   * 同上，但给 `dialect.sql()` + 参数数组的调用风格：只生成带 `?` 的谓词片段，
   * 值由调用方按出现顺序放进 params（这些调用点的值都来自库内回读或内部生成）。
   */
  idEqualsParam(column: string): string {
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ?`
      : `${column} = ?::bigint`
  }

  /** JSON 参数：PG 要显式 cast 成 jsonb（否则 `?::text` 一列存不进对象）。 */
  jsonParam(): string {
    return this.isSqlite ? '?' : '?::jsonb'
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
