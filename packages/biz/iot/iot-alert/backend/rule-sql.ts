/**
 * 规则引擎手写 SQL 的 schema 相关表达式。
 *
 * 占位符由 `tgm-ext` 的 `rawSql` 在边界上归一，本文件不再自己扫描 `?`。
 * 规则引擎已并入 `iot-alert`，这里与 `backend/sql.ts` 的重复适配器是历史遗留；
 * 新增代码应优先走 `db.queries()` / `selects()` / `writes()`，只有 JOIN、
 * 聚合、锁等端口表达不了的语句才保留裸 SQL。
 */
import { SqlDialect, type Db, type Dialect } from '@zjarlin/tgm-ext/backend'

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

export class RuleSql extends SqlDialect {
  constructor(db: Pick<Db, 'connection'>) {
    super(() => db.connection().dialect)
  }

  get name(): Dialect {
    return this.dialect
  }

  bindings(): RuleBindings {
    return new RuleBindings()
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  sql(statement: string): string {
    return statement
  }

  /**
   * 雪花号 keyset 下界：保持数据库内的十进制数值比较。
   *
   * 读取结果时 `idColumn()` 会 cast 成文本以保住 JS 精度，但该表达式不能反过来
   * 用于 `> 游标`：SQLite 的文本比较按字典序，`1000` 会排在 `999` 前，真实分页
   * 因而重复扫过已读行。游标绑定仍用十进制字符串，SQLite 只把参数和列显式转成
   * INTEGER 比较，PostgreSQL 转成 bigint 比较，全程不经过 JavaScript Number。
   */
  idGreaterThan(column: string, value: string, b: RuleBindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(value)
    return this.isSqlite
      ? `${column} > CAST(${placeholder} AS INTEGER)`
      : `${column} > ${placeholder}::bigint`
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

}

export function ruleSql(db: Pick<Db, 'connection'>): RuleSql {
  return new RuleSql(db)
}
