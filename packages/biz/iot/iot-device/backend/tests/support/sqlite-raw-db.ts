import type { Database } from 'bun:sqlite'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'

/**
 * 测试夹具的 `Db.client().rawSql` 替身。
 *
 * 生产驱动返回**数组行**并把列名 / 受影响行数记在同一个数组上；`namedResultOf()`
 * 依赖这份元数据把行转成对象。测试若直接返回对象行，列名就丢了，症状是
 * 查询结果全是 `undefined` —— 所以这里按驱动口径实现，而不是按调用方方便实现。
 */
export const rawSqlOf = (raw: Database) =>
  async (text: string, params: readonly unknown[] = []): Promise<readonly unknown[][]> => {
    const statement = raw.prepare(text)
    if (/^\s*select/i.test(text) || /\breturning\b/i.test(text)) {
      const columns = statement.columnNames
      const rows = statement.values(...(params as never[])) as unknown[][]
      recordRawSqlMeta(rows, { rowCount: rows.length, columns })
      return rows
    }
    const result = statement.run(...(params as never[]))
    const rows: unknown[][] = []
    recordRawSqlMeta(rows, { rowCount: Number(result.changes), columns: [] })
    return rows
  }
