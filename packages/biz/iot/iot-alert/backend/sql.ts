/**
 * 告警域手写 SQL 的 schema 相关表达式。
 *
 * 通知策略/组、告警记录、生命周期都是多表 join + JSONB 列 + 混合时间类型，
 * `tgm-ext` 的 `queries()`/`selects()` 表达不了，统一走 `rawSql`。
 *
 * **占位符不在这里**：`rawSql` 已经把 `?` / `?1` / `$1` 按连接归一，业务代码
 * 不再读 `db.connection().placeholder`。雪花号 cast、JSONB 写入、时间列投影
 * 继承 `tgm-ext` 的 `SqlDialect`；本文件只保留租户可见性谓词与 `Instant` 格式化。
 */
import { SqlDialect, type Db, type Dialect } from '@zjarlin/tgm-ext/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'

export type AlertSqlConnection = Pick<Db, 'connection'>

/** 一条正在拼的 SQL 的参数表。`add()` 返回方言中立的 `?N`，执行时由 `rawSql` 归一。 */
export class AlertBindings {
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

/** 告警域唯一允许读方言的地方；通用片段继承 `tgm-ext` 的 `SqlDialect`。 */
export class AlertSql extends SqlDialect {
  constructor(db: AlertSqlConnection) {
    super(() => db.connection().dialect)
  }

  get name(): Dialect {
    return this.dialect
  }

  bindings(): AlertBindings {
    return new AlertBindings()
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  sql(statement: string): string {
    return statement
  }

  /** 雪花号 keyset 下界：SQLite 按 INTEGER、PostgreSQL 按 bigint 做数值比较。 */
  idGreaterThan(column: string, value: string, b: AlertBindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(value)
    return this.isSqlite
      ? `${column} > CAST(${placeholder} AS INTEGER)`
      : `${column} > ${placeholder}::bigint`
  }

  /**
   * 写侧精确归属谓词：只命中 tenant_id 与访问租户完全相等的行。
   *
   * 空访问租户只命中 `tenant_id IS NULL` 的全局行；非空访问租户绝不借用
   * 全局行。非十进制租户直接恒假，且不把原文绑定进 SQL。
   */
  exactTenantOf(column: string, tenantId: string | null, b: AlertBindings): string {
    if (tenantId === null) return `${column} IS NULL`
    if (!/^\d+$/.test(tenantId)) return '1 = 0'
    const placeholder = b.add(tenantId)
    return this.isSqlite
      ? `${column} IS NOT NULL AND CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} IS NOT NULL AND ${column} = ${placeholder}::bigint`
  }

  /**
   * 读侧可见租户谓词：当前租户行加历史全局行。
   *
   * 空访问租户只读全局行；非空租户读 `tenant_id IS NULL OR tenant_id = ?`。
   * 通知策略族所有“可见性”读取都走这一条，避免子表与父表各自解释全局行。
   */
  visibleTenantOf(column: string, tenantId: string | null, b: AlertBindings): string {
    if (tenantId === null) return `${column} IS NULL`
    if (!/^\d+$/.test(tenantId)) return '1 = 0'
    const placeholder = b.add(tenantId)
    return this.isSqlite
      ? `(${column} IS NULL OR CAST(${column} AS TEXT) = ${placeholder})`
      : `(${column} IS NULL OR ${column} = ${placeholder}::bigint)`
  }

  /**
   * 无时区 `timestamp` 文本 → `Instant.toString()` 形状。
   *
   * 只用于 {@link timestampText} 的投影结果（PG `to_char(… 'US')` 给
   * `2026-11-30 00:00:01.234567`，没有时区标签）。按 UTC 墙钟解释，
   * 与冻结 Kotlin（JVM UTC + JDBC）同值。
   *
   * 一律拒绝 `Date`：`pg` 返回的 `Date` 已经带上了进程时区偏移，无法还原墙钟。
   * SQLite 的 `TIMESTAMP` 是毫秒整数或文本，不会走这一支；SQLite 的历史调用仍用
   * `timeText()`。丢掉这条守卫会让「忘记用 {@link timestampText} 投影」静默通过。
   */
  instantTextOfBare(value: unknown): string | null {
    if (value === null || value === undefined) return null
    if (value instanceof Date) throw new TypeError(`无时区 timestamp 必须先经 timestampText 投影：${value.toISOString()}`)
    if (typeof value === 'number') return Number.isFinite(value) ? this.formatInstantText(value, 3, 0) : null
    const text = String(value).trim()
    if (text.length === 0) return null
    if (/^-?\d+$/.test(text)) {
      const millis = Number(text)
      return Number.isFinite(millis) ? this.formatInstantText(millis, 3, 0) : text
    }
    const bare = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/.exec(text)
    if (bare === null) return text
    const [, year, month, day, hour, minute, second, fraction = ''] = bare
    const millis = Number((fraction + '000').slice(0, 3))
    const parsed = Date.UTC(Number(year), Number(month) - 1, Number(day),
      Number(hour), Number(minute), Number(second), millis)
    if (!Number.isFinite(parsed)) return text
    const nanosecond = Number((fraction + '000000000').slice(0, 9))
    return this.formatInstantText(parsed, fraction.length, nanosecond)
  }

  /**
   * `Instant.toString()` 形状（与 iot-device 的 formatter 同口径）。
   *
   * 整秒不写小数；秒以下按 3 位组或 6 位组，不剥尾零。`fractionDigits` 是原文
   * 位数（0 表示没有小数），`nanosecond` 是原文右补到 9 位的纳秒值。
   * 报表服务对带偏移的 ISO 文本也复用这一份，避免两处格式化漂移。
   */
  formatInstantText(epochMillis: number, fractionDigits: number, nanosecond: number): string {
    const date = new Date(epochMillis)
    if (Number.isNaN(date.getTime())) return ''
    const base = `${pad4(date.getUTCFullYear())}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
      + `T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`
    const millisPart = pad3(date.getUTCMilliseconds())
    const microsPart = fractionDigits >= 4 ? pad3(Math.floor(nanosecond / 1000) % 1000) : '000'
    if (fractionDigits === 0 || (millisPart === '000' && microsPart === '000')) return `${base}Z`
    const micros = millisPart + microsPart
    if (micros.slice(3) === '000') return `${base}.${micros.slice(0, 3)}Z`
    return `${base}.${micros}Z`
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

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function pad3(value: number): string {
  return String(value).padStart(3, '0')
}

function pad4(value: number): string {
  return String(value).padStart(4, '0')
}
