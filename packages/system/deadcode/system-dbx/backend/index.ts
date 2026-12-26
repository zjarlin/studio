/**
 * `/system/dbx` 的功能包后端入口。
 *
 * 分层：`controller/`（端点编排）、`service/`（权限 + 执行编排）、
 * 以及三个「只做一件事」的纯模块 —— `statement.ts`（词法判定）、
 * `quoting.ts`（方言字符串）、`catalog.ts`（表/列内省）。
 *
 * 与 `system-area` 的 `controller / service / model` 相比少了 `model/`：
 * 这个包的行形状就是协议的 `SqlTableSummary` / `SqlColumnSummary`，
 * 定义在 `shared/index.ts`（前端也要读同一份），再抄一份到 `model/` 只会多一处漂移点。
 *
 * 后端半边对外的**唯一**出口：测试与宿主只从这里取。
 */
export { SqlWorkbenchController } from './controller/sql-workbench-controller.ts'
export { sqlWorkbenchHttpPlugin } from './route.ts'
export {
  QUERY_TIMEOUT_MILLIS,
  SqlWorkbenchService,
  ALL_STATEMENT_KINDS,
  analyzeSql,
  assertKindContract,
  grantedOf,
  type SqlWorkbenchApi,
  type SqlWorkbenchDb,
} from './service/sql-workbench-service.ts'
export {
  DEFAULT_LIMIT,
  DDL_PERMISSION,
  MAX_LIMIT,
  READ_PERMISSION,
  StatementRejected,
  WRITE_PERMISSION,
  executeQuery,
  type ExecuteOptions,
  type QueryOutcome,
  type QueryRequest,
  type SqlQueryFailure,
  type SqlStatementKindAllowed,
} from './execute.ts'
export { analyzeStatement, wrapForRowLimit, type SqlStatementAnalysis, type SqlStatementKind } from './statement.ts'
export { ROW_ALIAS, probeLimitOf, transactionPlanOf, type TransactionPlan } from './quoting.ts'
export { listColumns, listTables, type ColumnEntry, type TableEntry, type CatalogConnection } from './catalog.ts'
export { normalizedValueOf, normalizeRow, type DbxRow } from './rows.ts'
