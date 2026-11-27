/**
 * `/iot/scada-asset/**` 的功能包后端入口 —— 后端半边对外的**唯一**出口。
 *
 * 二十一条已实现端点与它们用到的实体、仓库、服务：
 *
 * | 端点 | 服务 |
 * | --- | --- |
 * | `GET /pages/resolve`、`GET /pages/{code}`、`GET /pages/{code}/history` | `ScadaPageService` |
 * | `GET /runtime`（画布轮询） | `ScadaRuntimeService` |
 * | `PUT /runtime`（运行配置提交） | `ScadaRuntimeService` |
 * | `GET /state`（资产库状态） | `ScadaAssetService` |
 * | `POST /delete-resource`（画布「删除资产」） | `ScadaAssetService` |
 * | `GET /archived`（回收站按类型分页） | `ScadaAssetService` |
 * | `GET /changes`、`GET /changes/{changeId}`（变更历史） | `ScadaAssetService` |
 * | `GET /symbols`（全局图元目录） | `ScadaAssetService` |
 * | `GET /symbols/archived`、`GET /symbols/changes`、`GET /symbols/changes/{changeId}` | `ScadaAssetService`（`symbolsOnly` 分支） |
 * | `PUT /symbols`、`POST /symbols/delete`、`POST /symbols/restore` | `ScadaAssetService`（图元写侧） |
 * | `GET /flows`、`GET /flows/{code}`（流程面板的列表与打开） | `ScadaAssetService` |
 * | `GET /variable-table`、`GET /function-table`（点表导出） | `ScadaAssetService`（拼表在 `asset-table.ts`） |
 *
 * 其余 22 条仍是 Kotlin 独占 —— 见 `route.ts` 的 `SCADA_PAGE_RESERVED` 与台账。
 * 它们分成两族：发布写侧（`POST /pages`、`POST /pages/{code}/rollback`）需要
 * 「发布不可变 + 聚合修订」的完整不变量；资产库写侧（`/drawings`、`/resource`、
 * `/restore-resource`、`/symbols`、`/bundle`、点表、流程执行……）
 * 各自还有一份资产协议校验（`ScadaAssetValidation.kt` 的 1260 行）。
 * 半搬任何一族都会让那条不变量**看起来**已经实现 —— 那比没搬更危险。
 *
 * 为什么 `PUT /runtime` 能单独先落：它不碰「发布不可变」，只需要租户聚合锁 +
 * 一条带修订条件的 UPDATE（乐观锁），两样都已经在 `RuntimeSession` 里了。
 * 它是前端 `scada-runtime` 的运行配置面板唯一缺的那条端点。
 *
 * 为什么 `GET /archived` 能单独先落：它是纯读取，不碰 `ScadaAssetValidation`
 * 那 1260 行校验；而删除落地之后没有回收站，用户在工程树里删掉的东西就再也
 * 找不回来了 —— 两条端点是一件事的两半。
 *
 * 为什么 `GET /changes` 与 `GET /changes/{changeId}` 能单独先落：同样是一次有界的
 * 读（一条 count + 一条分页，或一条按双主键定位的单行）。它们唯一的「写」是与
 * `restore-resource` 共享的那条恢复路径，而那条仍留在 Kotlin —— 这一轮只提供
 * 「看清楚是哪一版」，不提供「一键回到那一版」。
 *
 * 为什么点表导出能单独先落：`GET /variable-table` 与 `GET /function-table` 是纯读
 * （`readState()` 之后拼成一段 TSV），判据只有 `authorize()` 的读那一半。而同一个
 * 路径下的 `PUT`（保存）与 `POST`（校验）要跑整份行解析与「同标识更新还是新建」，
 * 那是另一件事，仍留在 Kotlin。导出与导入**共用表头与列序**，所以这一轮先把
 * 列序钉死，导入落地时它就不用再动。
 *
 * 为什么流程两条能单独先落：它们是纯读（Kotlin `database.transaction { readState(...) }`，
 * 没有 `lockAggregate`、不写状态行），判据只有 `authorize()` 的读那一半 —— 要租户、
 * 不要求工程权限。而同一个前缀下的 `POST /flows/{code}/run` 要跑节点求值
 * （`NodeScadaEvaluator`），那是另一件事，仍留在 Kotlin。
 *
 * 为什么图元写侧三条能成一组：它们共用一句「这次写入的都是图元，就不要租户上下文」
 * —— 权限走三个等价码、锁只有 `iot.scada:symbols` 一把、响应是图元快照。
 * 于是它们不碰 `validateDrawingReferences`（画面那一串校验器）、不碰 `validateDevice`
 * （设备归属查询）、也不碰 `Guard.requireIntactBlocking`（在图元上恒为空）。
 * 校验面只有 `validateSymbolContent()` 那一支，也就是 `asset-validation.ts` 里
 * 已经落地的部分；写库只需要 `insertAsset` / `updateAsset` / `restoreAsset` /
 * `archiveAsset` 四条语句。`POST /restore-resource` 的非图元支仍留在 Kotlin ——
 * 它要判「同标识占用」「画面 500 上限」以及把恢复的画面补回 `layout`。
 */
export {
  IotScadaAsset,
  IotScadaAssetChange,
  IotScadaPageRelease,
  IotScadaState,
  IotScadaVariableLatest,
  SCADA_ASSET_ENTITIES,
} from './entities.ts'
export {
  controlVariables,
  dashboardScreens,
  dashboardVariables,
  drawingActionReferences,
  drawingApis,
  drawingVariables,
  references,
} from './asset-references.ts'
export type { DrawingActionReference } from './asset-references.ts'
export { AssetSession, ScadaAssetRepository } from './asset-repository.ts'
export type { AssetAggregateDbConnection } from './asset-repository.ts'
export { ScadaAssetService } from './asset-service.ts'
export { ScadaPageRepository } from './page-repository.ts'
export type { ScadaAssetDbConnection } from './page-repository.ts'
export { ScadaPageService, drawingSymbols } from './page-service.ts'
export { ScadaRuntimeRepository, RuntimeSession } from './runtime-repository.ts'
export type { RuntimeAsset, ScadaRuntimeDbConnection } from './runtime-repository.ts'
export { ScadaRuntimeService } from './runtime-service.ts'
export { ScadaAssetController } from './route.ts'
