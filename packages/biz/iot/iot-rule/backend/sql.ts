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

  nowExpr(): string {
    return this.isSqlite ? "(unixepoch('subsec') * 1000)" : 'now()'
  }
}

export function ruleSql(db: Pick<Db, 'connection'>): RuleSql {
  return new RuleSql(db)
}
