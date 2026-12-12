import { bindSqlPlaceholders, recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import type { PlaceholderStyle } from '@zjarlin/tgm-ext/contract'

interface QueryResult {
  readonly rows: readonly Record<string, unknown>[]
  readonly rowCount: number
}

/** 记录驱动实际收到的绑定，并用生产 rawSql 的数组行和列元数据返回模拟查询结果。 */
export function ruleTestSqlClient(
  style: PlaceholderStyle,
  execute: (sql: string, params: readonly unknown[]) => QueryResult | Promise<QueryResult>,
) {
  return {
    async rawSql(sql: string, bindings: readonly unknown[] = []) {
      const bound = bindSqlPlaceholders(sql, bindings, style)
      const result = await execute(bound.text, bound.params)
      const columns = Object.keys(result.rows[0] ?? {})
      const rows = result.rows.map((record) => columns.map((column) => record[column]))
      recordRawSqlMeta(rows, { columns, rowCount: result.rowCount })
      return rows
    },
  }
}
