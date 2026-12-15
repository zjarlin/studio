import { ruleTestSqlClient } from './rule-sql-client.ts'

type FakeRows = readonly Record<string, unknown>[]
type FakeResult = { readonly rows: FakeRows; readonly rowCount: number }
type Executor = (sql: string, params: readonly unknown[]) => FakeResult | Promise<FakeResult>

/**
 * 旧夹具只实现了 `query()`；生产服务现在走 `client().rawSql()`。
 * 这里把同一个执行器同时包成两种入口，避免每个用例重复造 client。
 */
export function fakeSqlClient(
  execute: Executor,
  style: 'numbered' | 'positional' = 'numbered',
) {
  return ruleTestSqlClient(style, async (sql, params) => await execute(sql, params))
}
