/**
 * 假连接：把垫片生成的 SQL 记下来，并按「行数组」预置结果。
 *
 * 这些用例**不连真库**：垫片的职责是「把 QueryBuilder 链翻成一条 SQL」，
 * 翻得对不对可以逐字断言；而「这条 SQL 在 PG 上跑不跑得通」属于 `grm-db` 的
 * 两种方言契约测试（那里有真 PG 与真 sql.js）。
 */
import type { DbDialect } from '@zjarlin/grm-db/backend'
import type { LegacyDbPorts, QuerySurface } from '../backend/manager.ts'

export interface Recorded {
  readonly text: string
  readonly params: readonly unknown[]
}

/** 记账用的假连接。字段可变，用例里直接赋值即可。 */
export class FakeDb {
  readonly statements: Recorded[] = []
  rows: readonly object[] = []
  rowCount = 0
  readonly ports: LegacyDbPorts

  constructor(dialect: DbDialect = 'postgres') {
    const surface: QuerySurface = {
      dialect,
      placeholder: dialect === 'postgres' ? 'numbered' : 'positional',
      query: async <R extends object>(text: string, params?: readonly unknown[]) => {
        this.statements.push({ text, params: params ?? [] })
        return { rows: [...this.rows] as R[], rowCount: this.rowCount }
      },
    }
    this.ports = {
      connection: () => surface,
      transaction: async (fn) => await fn(surface),
    }
  }

  /** 最后一条语句。没有语句时抛错（用例里写错流程时立刻可见）。 */
  get last(): Recorded {
    const item = this.statements[this.statements.length - 1]
    if (item === undefined) throw new Error('还没有任何语句被执行')
    return item
  }
}
