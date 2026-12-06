/**
 * 告警域手写 SQL 的方言适配与参数绑定。
 *
 * 通知策略/组、告警记录、生命周期都是多表 join + JSONB 列 + 混合时间类型，
 * `grm-db` 的 `queries()`/`selects()` 表达不了，统一走 `Db.query()` 裸 SQL。
 * 本文件把「占位符风格 / 雪花号 cast / JSONB 绑定 / 时间形状」收在一处，
 * 与 `iot-assembly/backend/sql.ts` 同口径（不跨包依赖，告警域自己持有一份）。
 */
import { placeholderOf, type Db, type DbDialect } from '@zjarlin/grm-db/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-http/shared'

export type AlertSqlConnection = Pick<Db, 'connection'>

/** 一条正在拼的 SQL 的参数表。`add()` 返回已带方言占位符的片段。 */
export class AlertBindings {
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

/** 告警域唯一允许读方言的地方。 */
export class AlertSql {
  constructor(private readonly db: AlertSqlConnection) {}

  get name(): DbDialect {
    return this.db.connection().dialect
  }

  get isSqlite(): boolean {
    return this.name === 'sqlite'
  }

  bindings(): AlertBindings {
    return new AlertBindings(this.db.connection().placeholder)
  }

  /** 把 `?` 占位符整体改写成当前连接风格，跳过单引号里的文本。 */
  sql(statement: string): string {
    const style = this.db.connection().placeholder
    if (style === 'positional') return statement
    let index = 0
    let out = ''
    let quoted = false
    for (let at = 0; at < statement.length; at += 1) {
      const char = statement[at]
      if (char === "'") {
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

  /** JSON 参数：PG 显式 `::jsonb`，SQLite 裸 `?`（业务侧写库前使用保真序列化）。 */
  jsonParam(): string {
    return this.isSqlite ? '?' : '?::jsonb'
  }

  /** 读 JSON 列：PG 驱动给对象、sql.js 给文本，统一在业务侧解析。 */
  jsonText(column: string): string {
    return this.isSqlite ? column : `CAST(${column} AS TEXT)`
  }

  /** 雪花号读：两种方言都 cast 成文本，避免 JS number 丢精度。 */
  idColumn(column: string, alias?: string): string {
    return `CAST(${column} AS TEXT)${alias === undefined ? '' : ` AS ${alias}`}`
  }

  /** 雪花号写：始终以十进制字符串绑定；非十进制生成恒假谓词。 */
  idEquals(column: string, value: string, b: AlertBindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(value)
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} = ${placeholder}::bigint`
  }

  idEqualsParam(column: string): string {
    return this.isSqlite ? `CAST(${column} AS TEXT) = ?` : `${column} = ?::bigint`
  }

  /** PG 的 `now()` / SQLite 的毫秒 epoch，用于库侧当前时间。 */
  nowExpr(): string {
    return this.isSqlite ? "(unixepoch('subsec') * 1000)" : 'now()'
  }

  /**
   * 时间值归一化：SQLite 的通知表是毫秒整数、`iot_alarm_lifecycle_event.occurred_at`
   * 是秒级 `CURRENT_TIMESTAMP` 字符串，PG 给 Date。读侧统一转 ISO 文本。
   */
  timeText(value: unknown): string | null {
    if (value === null || value === undefined) return null
    if (value instanceof Date) return value.toISOString()
    if (typeof value === 'number') return new Date(value).toISOString()
    return String(value)
  }

  /** JSON 列值归一化：PG 可能给对象，sql.js 给文本。 */
  jsonValue(value: unknown): Record<string, unknown> {
    const parsed = this.jsonTextValue(value)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  }

  jsonList(value: unknown): unknown[] {
    const parsed = this.jsonTextValue(value)
    return Array.isArray(parsed) ? parsed : []
  }

  /**
   * JSON 文本 → 保真值。
   *
   * `jsonValue()` / `jsonList()` 的读侧都把原文解析成 JS 值，再用普通
   * `JSON.stringify()` 送进响应或规则匹配 —— 19 位整数在这一步会再次舍入。
   * `parseJsonPreservingNumbers()` 把超出安全整数范围的整数 token 记成
   * `JSON.rawJSON` 标记，信封序列化时按原文写回。
   *
   * 标记只在不安全整数上出现，普通整数/浮点仍是普通 `number`，因此调用方的
   * 数值判据要保持 `jsonNumberValue()`，字符串判据要保持 `jsonTokenText()`
   * （见 `notify-resolve-service` 与 `alarm-event-outbox`）。
   */
  private jsonTextValue(value: unknown): unknown {
    if (value === null || value === undefined) return null
    if (typeof value !== 'string') return value
    const text = value.trim()
    if (text.length === 0) return null
    try {
      return parseJsonPreservingNumbers(text)
    } catch {
      return null
    }
  }
}

export function alertSql(db: AlertSqlConnection): AlertSql {
  return new AlertSql(db)
}
