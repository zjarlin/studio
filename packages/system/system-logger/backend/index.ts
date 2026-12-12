/**
 * 系统日志的功能包后端入口。
 *
 * 四层职责：`controller/`（端点编排，只声明「我是谁、要什么」）、`service/`（业务与读写）、
 * `model/`（行形状与写响应形状）、`route.ts`（端点表）。`contract.ts` 单独一层描述
 * 「这个包向平台要什么、要报哪些码」—— 它只被 `service/` 与 `route.ts` 消费。
 *
 * ## 库访问：ts-grm，且没有 `repository/` 这一层
 *
 * ```
 * 读 → db.queries(modelName, properties).list/count/range   （tgm-ext 的谓词读端口）
 * 写 → saveModelOnSession(db, session)(model, values)        （`tgm-ext` 的 save 一族）
 * 删 → 同上，root: 'UPDATE' + deleted: 1                      （四张表都是逻辑删）
 * ```
 *
 * 没有一处列名、没有一句 SQL：表名 / 列名 / 引号风格由连接的命名策略给。这也是
 * Kotlin 侧的现状 —— `OperateLogServiceImpl` 一族直接注入 `KSqlClient`。
 *
 * ## 四个 Service 的分工
 *
 * | 类 | 管什么 | Kotlin 对应 |
 * | --- | --- | --- |
 * | {@link LoggerReadService} | `page` / `get` / 六别名 / `list-by-condition` | `PersistentCrudOperations` 的读半边 |
 * | {@link LoggerWriteService} | `create` / `upsert` / `update` / `delete` / `delete-list` | 同一份的写半边 |
 * | {@link LoggerPageService} | 两条手写 `page-list` | `LoggerPageQueriesImpl` |
 * | {@link ApiErrorLogCommandService} | `PUT /update-status` | `ApiErrorLogCommandsImpl` |
 * | {@link LoggerExcelService} | 四张表的 Excel 三条 | `CrudExcelController` 混入（通用路径） |
 *
 * 前两个共用一个「一份引擎跑四个模型」的形状（元数据在各自的 `SPECS` 里）；
 * 后两个是 Kotlin 的手写类，各自只有一两条方法 —— 合进前两个会变成空壳。
 *
 * `@zjarlin/entity-model` 在本包的 `backend/` **一行都不出现**：表声明属于装配层，
 * 功能包只声明「我要哪些属性」（`contract.ts` 的 `*_PROPERTIES`）。
 */
export {
  ApiAccessLogController,
  ApiErrorLogController,
  LoginLogController,
  OperateLogController,
} from './controller/logger-controllers.ts'
export { LoggerReadService } from './service/logger-read.ts'
export type { LoggerConditions, LoggerModelCode, LoggerPage, LoggerViewOf } from './service/logger-read.ts'
export { LoggerWriteService } from './service/logger-write.ts'
export type { LoggerWriteViewOf } from './service/logger-write.ts'
export { LoggerPageService, operateLogExtraOf } from './service/logger-page.ts'
export { ApiErrorLogCommandService } from './service/logger-error.ts'
export { LoggerExcelService } from './logger-excel.ts'
export {
  API_ACCESS_LOG_ROUTE_KEY,
  API_ERROR_LOG_ROUTE_KEY,
  LOGIN_LOG_ROUTE_KEY,
  OPERATE_LOG_ROUTE_KEY,
  LOGGER_CRUD_ROUTE_SPECS,
  LOGGER_EXCEL_ROUTE_SPECS,
  apiAccessLogHttpPlugin,
  apiErrorLogHttpPlugin,
  loginLogHttpPlugin,
  operateLogHttpPlugin,
} from './route.ts'
export type { OperateLogExtra } from './model/operate-log-extra.ts'
export type { OperateLogPageRow, OperateLogView, OperateLogWriteView } from './model/operate-log-model.ts'
export type { LoginLogPageRow, LoginLogView, LoginLogWriteView } from './model/login-log-model.ts'
export type { ApiAccessLogView, ApiAccessLogWriteView } from './model/api-access-log-model.ts'
export type { ApiErrorLogView, ApiErrorLogWriteView } from './model/api-error-log-model.ts'
export * from './contract.ts'
