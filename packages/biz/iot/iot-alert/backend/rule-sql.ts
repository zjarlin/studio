/**
 * 规则引擎手写 SQL 的 schema 相关表达式。
 *
 * 占位符由 `tgm-ext` 的 `rawSql` 在边界上归一，本文件不再自己扫描 `?`。
 * 规则引擎已并入 `iot-alert`，这里与 `backend/sql.ts` 的重复适配器是历史遗留；
 * 新增代码应优先走 `db.queries()` / `selects()` / `writes()`，只有 JOIN、
 * 聚合、锁等端口表达不了的语句才保留裸 SQL。
 */
import { rewriteSqlPlaceholders, type Db, type Dialect } from '@zjarlin/tgm-ext/backend'

export class RuleBindings {
  private readonly values: unknown[] = []

  add(value: unknown): string {
    this.values.push(value)
    // 编号占位：同一个值在 SQL 里出现两次时只绑一次，`rawSql` 负责按方言展开。
    return `?${this.values.length}`
  }

  get bindings(): readonly unknown[] {
    return [...this.values]
  }
}

export class RuleSql {
  constructor(private readonly db: Pick<Db, 'connection'>) {}

  get name(): Dialect {
    return this.db.connection().dialect
  }

  get isSqlite(): boolean {
    return this.name === 'sqlite'
  }

  bindings(): RuleBindings {
    return new RuleBindings()
  }

  /** 把 `?` 占位符整体改写成当前连接风格；规则只有 `tgm-ext` 一份。 */
  sql(statement: string): string {
    return rewriteSqlPlaceholders(statement, this.db.connection().placeholder)
  }

  jsonText(column: string): string {
    return this.isSqlite ? column : `CAST(${column} AS TEXT)`
  }

  idColumn(column: string, alias?: string): string {
    return `CAST(${column} AS TEXT)${alias === undefined ? '' : ` AS ${alias}`}`
  }

  idEquals(column: string, value: string, b: RuleBindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(value)
    return this.isSqlite
      ? `CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} = ${placeholder}::bigint`
  }

  /**
   * 写侧/告警链路的精确归属谓词：只命中与访问租户完全相等的行。
   *
   * 空租户只命中 NULL 行；非十进制租户恒假且不绑定参数。SQLite 用 CAST
   * 文本比较，19 位租户号不经过 JavaScript 的 Number。`alias` 是表名或别名。
   */
  exactTenantOf(alias: string, tenant: string | null, b: RuleBindings): string {
    const column = `${alias}.tenant_id`
    if (tenant === null) return `${column} IS NULL`
    if (!/^\d+$/.test(tenant)) return '1 = 0'
    const placeholder = b.add(tenant)
    return this.isSqlite
      ? `${column} IS NOT NULL AND CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} IS NOT NULL AND ${column} = ${placeholder}::bigint`
  }

  /**
   * 规则定义的读取谓词：当前租户的行 + 历史全局（NULL）行。
   *
   * 与旧 JVM `tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?` 同义。
   * 空租户只读全局行；非十进制租户直接恒假，避免字符串被当作可比较值。
   * 新建和发布不经过此谓词，始终写入当前租户，防止全局行被任意租户改写。
   */
  allowsNullTenantOf(tenant: string | null, alias: string, b: RuleBindings): string {
    if (tenant === null) return `${alias}.tenant_id IS NULL`
    if (!/^\d+$/.test(tenant)) return '1 = 0'
    const placeholder = b.add(tenant)
    return this.isSqlite
      ? `(${alias}.tenant_id IS NULL OR CAST(${alias}.tenant_id AS TEXT) = ${placeholder})`
      : `(${alias}.tenant_id IS NULL OR ${alias}.tenant_id = ${placeholder}::bigint)`
  }

  nowExpr(): string {
    return this.isSqlite ? "(unixepoch('subsec') * 1000)" : 'now()'
  }

  /** 时间窗口的绑定值：SQLite 写整数毫秒，PG 写 ISO 文本。 */
  timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  /** 无时区 timestamp 列 → UTC 墙钟文本（PG 专用）；SQLite 保持原列由业务侧处理。 */
  timestampText(column: string): string {
    if (this.isSqlite) return column
    return `to_char(${column}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${column}`
  }

  /** 时间读侧统一转 ISO 文本：PG 给 Date、SQLite 给毫秒整数或文本。 */
  timeText(value: unknown): string | null {
    if (value === null || value === undefined) return null
    if (value instanceof Date) return value.toISOString()
    if (typeof value === 'number') return new Date(value).toISOString()
    return String(value)
  }
}

export function ruleSql(db: Pick<Db, 'connection'>): RuleSql {
  return new RuleSql(db)
}
