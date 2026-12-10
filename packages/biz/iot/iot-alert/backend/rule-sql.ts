/**
 * 规则引擎手写 SQL 的方言适配。
 *
 * 与 `iot-alert/backend/sql.ts` 同口径但**不跨包 import**：功能包门禁禁止
 * 跨切片直连后端内部文件（feature-package-check 第 5 条），各包持有一份薄的
 * 方言适配器是本项目既有做法（iot-assembly 也是自己一份）。
 */
import { placeholderOf, type Db, type DbDialect } from '@zjarlin/grm-db/backend'

export class RuleBindings {
  private readonly values: unknown[] = []

  constructor(private readonly style: ReturnType<Db['connection']>['placeholder']) {}

  add(value: unknown): string {
    this.values.push(value)
    return placeholderOf(this.style, this.values.length)
  }

  get bindings(): readonly unknown[] {
    return [...this.values]
  }
}

export class RuleSql {
  constructor(private readonly db: Pick<Db, 'connection'>) {}

  get name(): DbDialect {
    return this.db.connection().dialect
  }

  get isSqlite(): boolean {
    return this.name === 'sqlite'
  }

  bindings(): RuleBindings {
    return new RuleBindings(this.db.connection().placeholder)
  }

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
   * 文本比较，19 位租户号不经过 JavaScript 的 Number。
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
}

export function ruleSql(db: Pick<Db, 'connection'>): RuleSql {
  return new RuleSql(db)
}
