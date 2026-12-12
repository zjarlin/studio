import type { Dialect } from './contract.ts'

/** 在 `sql-dialect` 里能接受的最小连接事实：一个方言名或它的惰性来源。 */
export type SqlDialectSource = Dialect | (() => Dialect)

/** 只要求能追加参数；`AlertBindings` / `RuleBindings` / `SqlBindings` 都结构性满足。 */
export interface SqlBinder {
  add(value: unknown): string
}

/**
 * 裸 SQL 里与**列类型 / 方言**相关的表达式。
 *
 * `rawSql` 只抹平占位符与参数；`jsonb`、雪花号、库侧当前时间、无时区
 * `timestamp` 投影这些都要知道目标列的形状。把它们收在这里，功能包只写
 * `dialect.jsonParam(slot)` / `dialect.nowExpr()`，不再各自判断 `isSqlite`。
 *
 * 构造参数可以是一个方言名，也可以是 `() => dialect`。后者用于 `Db` 服务：
 * 连接资源是惰性建的，构造时不一定已经存在。
 */
export class SqlDialect {
  constructor(private readonly source: SqlDialectSource) {}

  get dialect(): Dialect {
    return typeof this.source === 'function' ? this.source() : this.source
  }

  get isSqlite(): boolean {
    return this.dialect === 'sqlite'
  }

  /** JSON 列读成文本：PG 的 `jsonb` 要 cast，SQLite 本来就是 TEXT。 */
  jsonText(column: string): string {
    return this.isSqlite ? column : `CAST(${column} AS TEXT)`
  }

  /** 雪花号投影：两种方言都 cast 成文本，避免 JS number 丢 19 位精度。 */
  idColumn(column: string, alias?: string): string {
    const expr = `CAST(${column} AS TEXT)`
    return alias === undefined ? expr : `${expr} AS ${alias}`
  }

  /** 雪花号绑定值：始终以十进制字符串交给驱动。 */
  id(value: string): string {
    return value
  }

  /**
   * 雪花号等值谓词。
   *
   * PG 写 `col = $n::bigint`，保留列上的 B-tree 索引；SQLite 写
   * `CAST(col AS TEXT) = ?`，绑十进制字符串再按文本比较。非十进制值生成
   * 恒假谓词，避免 PG 抛 `invalid input syntax` 把 400 变 500。
   */
  idEquals(column: string, value: string, binder: SqlBinder): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = binder.add(this.id(value))
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} = ${placeholder}::bigint`
  }

  /** 同上，但给 `sql()` + 参数数组的调用风格：只生成带 `?` 的谓词片段。 */
  idEqualsParam(column: string): string {
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ?`
      : `${column} = ?::bigint`
  }

  /** JSON 参数：PG 显式 `::jsonb`，SQLite 裸占位符。 */
  jsonParam(slot: string): string {
    return this.isSqlite ? slot : `${slot}::jsonb`
  }
  /** 从 JSON 列取标量文本：PG `->>`，SQLite `json_extract`。 */
  jsonExtractText(column: string, path: string): string {
    return this.isSqlite
      ? `json_extract(${column}, '$.${path}')`
      : `${column}->>'${path}'`
  }

  /** JSON 值的类型表达式：PG `jsonb_typeof`，SQLite `json_type`。 */
  jsonTypeOf(column: string, path: string): string {
    return this.isSqlite
      ? `json_type(${column}, '$.${path}')`
      : `jsonb_typeof(${column}->'${path}')`
  }


  /** 库侧当前时刻：PG `now()`，SQLite 毫秒 epoch。 */
  nowExpr(): string {
    return this.isSqlite ? "(unixepoch('subsec') * 1000)" : 'now()'
  }

  /** 库侧当前时刻 + 一个毫秒绑定的租约：PG interval，SQLite 整数加法。 */
  nowPlusExpr(millisSlot: string): string {
    return this.isSqlite
      ? `((unixepoch('subsec') * 1000) + ${millisSlot})`
      : `(now() + (${millisSlot} * interval '1 millisecond'))`
  }

  /**
   * 无时区 `timestamp` 列 → UTC 墙钟文本（PG 专用）。
   *
   * `pg` 驱动把 `timestamp without time zone` 按 Node 进程本地时区解析成
   * `Date`，而 JVM 按 UTC 墙钟解释；`to_char` 只格式化库里的字段值，不读
   * 会话时区。SQLite 的 `TIMESTAMP` 是弱类型，保持原列由业务侧处理。
   */
  timestampText(column: string, alias?: string): string {
    const name = alias ?? column
    return this.isSqlite
      ? (name === column ? column : `${column} AS ${name}`)
      : `to_char(${column}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${name}`
  }

  /** 时间窗口的绑定值：SQLite 整数毫秒，PG ISO 文本。 */
  timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  /** 时间读侧统一转 ISO 文本：PG 给 Date，SQLite 给毫秒整数或文本。 */
  timeText(value: unknown): string | null {
    if (value === null || value === undefined) return null
    if (value instanceof Date) return value.toISOString()
    if (typeof value === 'number') return new Date(value).toISOString()
    return String(value)
  }

  /** SQLite 的 `prepare/bind` 不认 boolean；PG 保持原生布尔。 */
  bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }
  /** 行锁子句：SQLite 的写事务本身串行，不支持/不需要 `FOR UPDATE`。 */
  forUpdate(): string {
    return this.isSqlite ? '' : ' FOR UPDATE'
  }

  /** 带表别名的行锁：PG `FOR UPDATE OF s, n`，SQLite 空串。 */
  forUpdateOf(...tables: string[]): string {
    if (this.isSqlite) return ''
    return tables.length === 0 ? ' FOR UPDATE' : ` FOR UPDATE OF ${tables.join(', ')}`
  }

}

/** 从方言名或惰性来源取一个适配器。 */
export function sqlDialectOf(source: SqlDialectSource): SqlDialect {
  return new SqlDialect(source)
}
