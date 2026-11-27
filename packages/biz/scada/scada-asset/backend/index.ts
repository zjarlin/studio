/**
 * `/iot/scada-asset/**` 的功能包后端入口 —— 后端半边对外的**唯一**出口。
 *
 * 四十三条已实现端点与它们用到的实体、仓库、服务：
 *
 * | 端点 | 服务 |
 * | --- | --- |
 * | `GET /pages/resolve`、`GET /pages/{code}`、`GET /pages/{code}/history` | `ScadaPageService` |
 * | `GET /runtime`（画布轮询） | `ScadaRuntimeService` |
 * | `PUT /runtime`（运行配置提交） | `ScadaRuntimeService` |
 * | `GET /history`（位号采样历史） | `ScadaRuntimeService` |
 * | `GET /state`（资产库状态） | `ScadaAssetService` |
 * | `POST /delete-resource`（画布「删除资产」） | `ScadaAssetService` |
 * | `GET /archived`（回收站按类型分页） | `ScadaAssetService` |
 * | `GET /changes`、`GET /changes/{changeId}`（变更历史） | `ScadaAssetService` |
 * | `GET /symbols`（全局图元目录） | `ScadaAssetService` |
 * | `GET /symbols/archived`、`GET /symbols/changes`、`GET /symbols/changes/{changeId}` | `ScadaAssetService`（`symbolsOnly` 分支） |
 * | `PUT /symbols`、`POST /symbols/delete`、`POST /symbols/restore` | `ScadaAssetService`（图元写侧） |
 * | `GET /flows`、`GET /flows/{code}`（流程面板的列表与打开） | `ScadaAssetService` |
 * | `POST /flows/{code}/run`（流程执行：十一类节点，九类纯 TS） | `ScadaFlowService`（表达式求值在 `asset-flow-expression.ts`，脚本调 `@zjarlin/scada-evaluator/script.mjs`） |
 * | `GET /apis/{code}`（接口声明的裸 `content`） | `ScadaAssetService`（校验在 `asset-validation.ts` 的 `validateApiResource`） |
 * | `POST /default-apis`（补齐九条内置接口声明，幂等） | `ScadaAssetService`（内置表是同文件的 `DEFAULT_SCADA_PAGE_APIS`） |
 * | `POST /preview`（变量/函数试算，草稿不落库） | `ScadaPreviewService`（求值在 `@zjarlin/scada-evaluator`，读库在 `ScadaAssetService#previewState`） |
 * | `POST /control-preview`（FBD/SFC 试算，读已保存版本） | `ScadaPreviewService`（读库在 `ScadaAssetService#controlPreviewState`） |
 * | `GET /variable-table`、`GET /function-table`（点表导出） | `ScadaAssetService`（拼表在 `asset-table.ts`） |
 * | `POST /variable-table`、`POST /function-table`（点表校验） | `ScadaAssetService`（计划在 `asset-variable-table.ts` / `asset-function-table.ts`） |
 * | `PUT /variable-table`、`PUT /function-table`（点表保存） | `ScadaAssetService`（共用 `saveTable`，引用完整性走 `asset-guard.ts`） |
 * | `PUT /resource`（单条资产保存，八种 kind 共用） | `ScadaAssetService`（校验在 `asset-resource-validation.ts`） |
 * | `POST /restore-resource`（归档资产恢复，八种 kind 共用） | `ScadaAssetService`（配额在 `requireRestoreQuota`，`layout` 补写在 `layoutWithRestoredScreen`） |
 * | `POST /pages`（发布页面：新修订 + 不可变快照） | `ScadaPageService`（七步在 `publish`，事务借自 `ScadaAssetService#transact`） |
 * | `POST /pages/{code}/rollback`（回滚到指定版本，本质是「再发一版」） | `ScadaPageService`（`rollback` 复用 `publish` 的同一条追加路径） |
 * | `GET /bundle`、`POST /bundle`、`POST /bundle/preview`（工程包导出/导入/预览） | `ScadaAssetService`（编解码在 `asset-bundle.ts`） |
 * | `GET /symbols/bundle`、`POST /symbols/bundle`、`POST /symbols/bundle/preview`（图元包三条） | `ScadaAssetService`（同一组方法，`symbolsOnly` 换掉权限与快照） |
 * | `POST /actions`（画面运行态动作：六种 `type`） | `ScadaActionService`（四种能执行、两种显式 400；`RUN_FLOW` / `RUN_SCRIPT` 委托 `ScadaFlowService`，写内部变量在 `ScadaAssetService#setInternalVariable`） |
 *
 * **`SCADA_PAGE_RESERVED` 现在是空的**：43 条端点全部实现（R3.52 接上最后一条
 * `POST /flows/{code}/run`）。
 *
 * 两处「不是还没搬，而是这个宿主没有那个能力」留在服务层，都回**显式 400**
 * 并写明缺什么（不是 404、不是悄悄成功）：
 *
 * - `POST /actions` 的六种 `type` 里，`WRITE_DEVICE` 与 `HTTP_REQUEST` 要设备会话
 *   与 HTTP 网关（这两种确实没移交）；`SET_VARIABLE` 与 `WRITE_INPUT`（按**服务端
 *   已保存**的画面解析绑定与安全区）自 R3.51 起能执行，`RUN_FLOW` 与 `RUN_SCRIPT`
 *   自 R3.52 起委托给 `ScadaFlowService` —— 六种里四种能跑。
 * - `POST /flows/{code}/run` 的十一类节点里，`DEVICE_READ` / `DEVICE_WRITE`
 *   要 `DeviceSessionRegistry` 租一条真连接；其余九类纯 TS（R3.52）。
 *
 * 剩下的这四句 400 全都是「同一件事的两种失败形状」：半搬会让前端拿到一句
 * 「成功」而设备一个字节都没动 —— 那比 400 难查得多。
 *
 * 节点求值的**读侧**两条（`/preview` 与 `/control-preview`）已于 R3.50 落地：
 * 它们只需要「已保存的资产 + 设备采样快照」，两样都有 —— 采样走
 * `TELEMETRY_LATEST` 端口（调用期解析，缺席时特征值原样报 `MISSING`），
 * 求值走 `@zjarlin/scada-evaluator/assets.mjs` 的 `previewResource()` /
 * `previewControl()`，与 `runner.mjs` 的子进程里跑的是**同一份函数**。
 *
 * 打包六条（`/bundle`、`/symbols/bundle` 各三条）**已经落地**（R3.49）：它们不带
 * 节点求值、也不碰设备会话，只有「整库的引用图重算」这一件 —— 而那是
 * `asset-guard.ts` 里已经有的一份（与 `PUT /drawings`、`PUT /resource` 共用）。
 *
 * 发布写侧（`POST /pages`、`POST /pages/{code}/rollback`）**已经落地**（R3.48）：
 * 「发布不可变 + 聚合修订」的完整不变量由 `ScadaPageRepository#sessionOf` 一条会话
 * 承担（`pg_advisory_xact_lock` 绑会话，锁/读聚合修订/读写发布表必须同一条连接），
 * 于是这一族不再是「两族之一」，只剩打包与求值那一族。
 * 点表六条已经**不在**这两族里：它的校验面是 `asset-variable.ts`（内容校验）与
 * `asset-guard.ts`（引用完整性），两者都已落地，所以能整组搬完。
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
 * 为什么点表六条能成一组：导出（`GET` 两条）、校验（`POST` 两条）、保存（`PUT` 两条）
 * 共用**同一份列序与逐格解析**（`asset-table.ts` 的表头常量 + `asset-variable-table.ts`
 * / `asset-function-table.ts` 的解析器）。导出先落地是「先钉死列序」，导入随后落地时
 * 一个字节的协议都没再动 —— 这一轮补上的是「能看不能改」那半边。
 *
 * 点表这一组的引用完整性走 `asset-guard.ts`，它的判据是 `@zjarlin/scada-evaluator`
 * 的 `analyzeAssetGraph()` —— **浏览器运行期用的同一个文件**。Kotlin 那边要靠起一个
 * Node 子进程 + 序列化才能用上它，所以它写了「桥接失败就退化成环路检测」那一套；
 * 这里没有桥，也就没有那一整类退化（见 `asset-guard.ts` 的文件头）。
 *
 * 为什么接口两条能成一组：它们共用「接口是**本租户**的活资产」这一句话 ——
 * `GET` 只投影 `content` 且带 `deleted=0`，`POST` 只新增（`code` 或 `name` 任一已
 * 占用就跳过，占用集**含回收站**）。九条内置声明的形状校验只有一支
 * （`validateApiResource` → `@zjarlin/scada-evaluator` 的 `validateApiContent`，
 * 也就是运行态沙箱用的同一份判据），所以这一组不需要动画面校验器、不需要读引用图、
 * 也不需要判设备归属。它们最高优先：`scada-asset-cache.ts#loadScadaAssets()`
 * 在第一次加载资产库之前就打 `/default-apis`，这条 404 会让整个组态工作台的
 * 资产库打不开。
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
 *
 * 为什么 `PUT /resource` 能单独落（先于 `/restore-resource` 与 `/bundle*`）：
 * 它是**写侧唯一一条「一次一条」**的入口，八种 kind 共用，而它的九步里没有一步
 * 需要「发布不可变」或「整批替换」。三块本来以为要一起搬的东西本轮各自落定：
 *
 * 1. 内容校验的**五支缺口**（大屏、流程、脚本、控制逻辑、兜底句）单独成文件
 *    `asset-resource-validation.ts`，一个字节的库都不碰 —— 于是它可以先用
 *    40 条纯函数判据钉住（`resource-validation.test.ts`），再谈落库；
 * 2. 五档配额与三条设备判据只依赖 `readState()` / `deviceIdsOf()`，两样都在
 *    `asset-repository.ts` 里已经存在（`PUT /drawings` 用过同一个 `readState`）；
 * 3. 图元支的分锁与返回形状**复用** `saveSymbol()` 已经有的
 *    `lockAggregate(SYMBOL_LOCK_KEY)` + `symbolSaveState()`，没有第二份实现。
 *
 * 剩下那 4 条要的共同件是「节点求值」（`/preview`、`/control-preview`、`/actions`、
 * `/flows/{code}/run` 要跑 `NodeScadaEvaluator` 外加设备采样）—— 那件事不在这条
 * 端点的射程里。打包六条已经落地（R3.49），它们要的「整库引用图重算」正是
 * `asset-guard.ts` 里那份，与 `PUT /drawings` 同源。
 *
 * 为什么 `POST /restore-resource` 能接着落：它与 `PUT /resource` **共用九步里的
 * 七步**（内容校验、设备三支、配额、快照、头/体积、`requireIntact`、审计），差别只有
 * 「内容来源是归档行」与「归还形状是整份状态」。三块本来就有的能力直接复用：
 * `archivedAssetOf()`（回收站那一轮）、`validateSnapshots()`（这一轮抽成按 kind 分派）、
 * 三个设备判据（这一轮从 `validateResourceReferences()` 里拆出来）。
 *
 * 唯一**新增**的两件事都不大：`requireRestoreQuota()`（四条独立 `if`，与保存那一支
 * 刻意不共用 —— 恢复不判 `FLOW`/`SCRIPT`/`DASHBOARD`）与
 * `layoutWithRestoredScreen()`（幂等的两条「没有才加」）。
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
  drawingSymbols,
  drawingVariables,
  references,
} from './asset-references.ts'
export type { DrawingActionReference } from './asset-references.ts'
export { AssetSession, ScadaAssetRepository } from './asset-repository.ts'
export type { AssetAggregateDbConnection } from './asset-repository.ts'
export { ACTION_TYPES, ScadaActionService } from './asset-action.ts'
export { evaluateFlowBoolean, evaluateFlowExpression } from './asset-flow-expression.ts'
export type { FlowValues } from './asset-flow-expression.ts'
export { ScadaFlowService } from './asset-flow.ts'
export {
  ScadaPreviewService,
  TELEMETRY_LATEST,
  type ScadaTelemetryLatest,
} from './asset-preview.ts'
export type { ScadaControlPreviewState, ScadaPreviewState } from './asset-preview.ts'
export { ScadaAssetService } from './asset-service.ts'
export { ScadaPageRepository } from './page-repository.ts'
export type { ScadaAssetDbConnection } from './page-repository.ts'
export { ScadaPageService } from './page-service.ts'
export { ScadaRuntimeRepository, RuntimeSession } from './runtime-repository.ts'
export type { RuntimeAsset, ScadaRuntimeDbConnection } from './runtime-repository.ts'
export { ScadaRuntimeService } from './runtime-service.ts'
export { ScadaAssetController } from './route.ts'
