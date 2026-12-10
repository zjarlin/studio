/**
 * 告警域手写 SQL 的方言适配与参数绑定。
 *
 * 通知策略/组、告警记录、生命周期都是多表 join + JSONB 列 + 混合时间类型，
 * `grm-db` 的 `queries()`/`selects()` 表达不了，统一走 `Db.query()` 裸 SQL。
 * 本文件把「占位符风格 / 雪花号 cast / JSONB 绑定 / 时间形状」收在一处，
 * 与 `iot-assembly/backend/sql.ts` 同口径（不跨包依赖，告警域自己持有一份）。
 */
import { placeholderOf, type Db, type DbDialect } from '@zjarlin/grm-db/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'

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

  idEqualsParam(column: string): string {
    return this.isSqlite ? `CAST(${column} AS TEXT) = ?` : `${column} = ?::bigint`
  }

  /** PG 的 `now()` / SQLite 的毫秒 epoch，用于库侧当前时间。 */
  nowExpr(): string {
    return this.isSqlite ? "(unixepoch('subsec') * 1000)" : 'now()'
  }

  /**
   * 无时区 `timestamp` 列 → UTC 墙钟文本（PG 专用）。
   *
   * `pg` 驱动把 `timestamp without time zone` 按 **Node 进程本地时区** 解析成
   * `Date`，而 JVM（JDBC + `Etc/UTC`）按 UTC 墙钟解释。带 `TIMESTAMPTZ` 的列不受
   * 影响，因为驱动拿到的是绝对时刻。凡是读这一类列的地方都改成投影本函数给出的
   * 文本，再由 `timeText()` / `instantTextOf()` 统一格式化。
   *
   * `to_char` 只按库里的字段值格式化，不读会话时区；`U` 前缀给 6 位微秒，
   * 与 `Instant.toString()` 的微秒形状一致。SQLite 的 `TIMESTAMP` 是弱类型，
   * 保持原列由业务侧处理整数毫秒与文本两种存储形态。
   */
  timestampText(column: string): string {
    if (this.isSqlite) return column
    return `to_char(${column}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${column}`
  }

  /**
   * 时间值归一化：SQLite 的通知表是毫秒整数、`iot_alarm_lifecycle_event.occurred_at`
   * 是秒级 `CURRENT_TIMESTAMP` 字符串，PG 给 Date。读侧统一转 ISO 文本。
   *
   * 无时区 `timestamp` 的 PG 列必须先经 {@link timestampText} 投影成文本，否则
   * `Date` 已经带上了进程时区偏移，这里无从还原。
   */
  timeText(value: unknown): string | null {
    if (value === null || value === undefined) return null
    if (value instanceof Date) return value.toISOString()
    if (typeof value === 'number') return new Date(value).toISOString()
    return String(value)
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
