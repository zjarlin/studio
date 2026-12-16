/**
 * 「产品与设备」功能包的后端半边入口。
 *
 * 按 Kotlin 的分层摆：`controller/`（端点编排）、`service/`（读写与树）、
 * `model/`（行形状）、`entities.ts`（表声明）。Controller 只认 Service，
 * Service 只认 `GRM_DB`（ts-grm 的 `Db`，按端点收窄成 `Pick<Db, …>`），Model 不含逻辑
 * —— 与 `system-post` 同一套切法。
 *
 * 前端半边（`frontend/**` 与 `shared/{api,http-service}.ts` 的 HTTP 适配器、`pages.ts`）
 * 由宿主 `ui` 的 `vue-tsc` 与 Vite 检查。API 默认实现住在 `shared/`（`exports['./di']`），
 * **不是**这里的服务端实现 —— `shared/api.ts` 与 `backend/` 是两件事，别混。
 */
export {
  AssetRoutes,
  DeviceCategoryController,
  DeviceController,
  ProductCategoryController,
  ProductController,
} from './controller/asset-controller.ts'
export { GrmAssetReadService, graphNodeOf } from './service/grm-asset-read.ts'
export { GrmAssetWriteService } from './service/grm-asset-write.ts'
export { DeviceTopologyService } from './service/device-topology.ts'
export {
  AssetExcelService,
  DEVICE_CATEGORY_TITLE,
  DEVICE_KEY_TITLE,
  DEVICE_NAME_TITLE,
  STATUS_TITLE,
  KEEPALIVE_TITLE,
  ADDRESS_TITLE,
  INSTALL_DATE_TITLE,
  PRODUCT_TITLE,
  CONNECTION_ADDRESS_TITLE,
  PORT_TITLE,
  PLC_TYPE_TITLE,
  MODBUS_UNIT_ID_TITLE,
  MODBUS_BASE_ADDRESS_TITLE,
  deviceImportNotification,
  normalizeDeviceImportCategoryPath,
} from './service/asset-excel.ts'
export {
  IOT_DEVICE_ENTITIES,
  IotProduct,
  IotProductCategory,
  IotDevice,
  IotDeviceCategory,
  BaseNodeRelation,
  DeviceCategoryMapping,
} from './entities.ts'
export type {
  AssetConditions,
  AssetKind,
  AssetPage,
  AreaView,
  CategoryKind,
  CategoryTreeNode,
  CategoryView,
  DeviceBriefView,
  DeviceConfigView,
  DeviceProductView,
  DeviceTopologyDeleteQuery,
  DeviceTopologyDeviceView,
  DeviceTopologyGraphView,
  DeviceTopologyNodeInput,
  DeviceTopologyNodeView,
  DeviceTopologyRelationView,
  DeviceTreeNodeView,
  DeviceTreeQuery,
  DeviceView,
  FastTopologyInput,
  DisplayConfigView,
  GraphNodeView,
  GraphPayload,
  GraphQuery,
  GraphRelationView,
  GraphTreeQuery,
  ProductView,
  ProtocolView,
  ThingModelView,
  TreeMoveInput,
  TreeParentInput,
} from './model/asset-model.ts'

// 装配与采集读侧共用本包的服务和 Controller。
export { ComponentController } from './controller/component-controller.ts'
export { ComputedPointController } from './controller/computed-point-controller.ts'
export {
  CERTIFICATE_KINDS,
  MAX_CERTIFICATE_BYTES,
  OpcUaCertificateController,
  receiveCertificate,
  suffixesOf,
  type ReceivedCertificate,
} from './controller/opcua-certificate-controller.ts'
export {
  AssemblyDeviceController,
  AssemblyProductController,
  AssemblyRoutes,
} from './controller/assembly-controller.ts'
export { AssemblyOverviewController } from './controller/assembly-overview-controller.ts'
export {
  DriverBindingController,
  IngestionApiController,
  IngestionRoutes,
  ThingBindingController,
} from './controller/ingestion-controller.ts'
export { ComponentCatalogService } from './service/component-catalog-service.ts'
export { AssemblyViewService, ASSEMBLY_VIEW_SERVICE } from './service/assembly-view-service.ts'
export { ComputedPointRepository } from './service/computed-point-repository.ts'
export type { ComputedDb, ComputedPointDetailRow, ComputedPointQuery } from './service/computed-point-repository.ts'
export { ComputedPointService } from './service/computed-point-service.ts'
export type { ComputedPointTestInput } from './service/computed-point-service.ts'
export { evaluateComputedPoints } from './service/computed-evaluation.ts'
export type { ComputedEvaluation, ComputedEvaluationInput } from './service/computed-evaluation.ts'
export {
  evaluateComputedExpression,
  parseComputedExpression,
  roundToPrecision,
} from './service/computed-expression.ts'
export type { ComputedExpressionResult } from './service/computed-expression.ts'
export { compileAssemblyPlan } from './service/assembly-plan.ts'
export type { AssemblyPlan, PlanInteraction } from './service/assembly-plan.ts'
export { AssemblyWriteService } from './service/assembly-write-service.ts'
export type { AssemblyWriteDbConnection } from './service/assembly-write-service.ts'
export { EffectiveModelService } from './service/effective-model-service.ts'
export { TelemetryQueryService, TELEMETRY_QUERY_SERVICE } from './service/telemetry-query-service.ts'
export {
  boolOf,
  effectiveConnectionStateOf,
  epochMillisOf,
  STALE_MILLIS,
} from './service/connection-state.ts'
export { AssemblyOverviewService } from './service/assembly-overview-service.ts'
export { IotStatsController } from './controller/stats-controller.ts'
export { IotHomeStatsController } from './controller/home-stats-controller.ts'
export { IotStatsService } from './service/stats-service.ts'
export type {
  DashboardStats,
  DeviceDistributionPoint,
  DeviceMessageStats,
  DeviceStats,
  DeviceStatusCount,
  OnlineStats,
  ProductStats,
  StatsOverview,
  StatsTimePoint,
} from './model/stats-model.ts'
export { CONTROLLERS } from './controllers.ts'
export { DEVICE_PREVIEW } from './service/telemetry-query-service.ts'
export type { PropertyStatistics, BucketStatistics, DevicePreview } from './service/telemetry-query-service.ts'
export { OperationExecutionService, OPERATION_EXECUTION_SERVICE, OPERATION_EXECUTOR } from './service/operation-execution-service.ts'
export type { OperationKind, OperationDbConnection, OperationExecutor } from './service/operation-execution-service.ts'
export { EventTypeBrowseService, EVENT_TYPE_BROWSER } from './service/event-type-browse-service.ts'
export type { EventTypeBrowser } from './service/event-type-browse-service.ts'
export { ThingDescriptionService } from './service/thing-description-service.ts'
export {
  asOpcUaCertificateStore,
  CERT_KEY_PREFIX,
  CERT_REFERENCE_PREFIX,
  MISSING_SECRET_MESSAGE,
  OPCUA_CREDENTIAL_SECRET,
  OpcUaCredentialService,
  STORED_KEY,
  undecryptableMessage,
} from './service/opcua-credential-service.ts'
export { SecretTextCipher } from './service/secret-text-cipher.ts'
export { BindingPageService } from './service/binding-page-service.ts'
// 协议接入配置的只读校验（`POST /iot/ingestion/config/validate`）；写侧
// `CapabilityBindingRule` 也复用同一份逐条收集逻辑。
export {
  IngestionConfigValidationService,
  ingestionConfigValidationInputOf,
  validateIngestionConfig,
  type IngestionConfigValidationInput,
  type IngestionConfigValidationResult,
} from './service/ingestion-config-validation-service.ts'
// 写侧**业务规则**贡献点（`@Single(ContractWriteRule)`）：`iot/{driver,thing}-binding`
// 的 create/upsert/update 由 `system-contract-crud` 的契约 CRUD 接管，这里只补
// 它说不出来的那一层（能力清单校验、轮询配置校验）。
//
// **必须在这个入口求值**：`cordis-ext` 的 `@Single` 注册表在 `InversifyBackend`
// 构造期一次性装进容器，之后再求值的模块不会补登记（见 `contribution.ts` 文件头）。
// 宿主 `backend-ts/src/app/host/plugins.ts` 对本入口是值导入，所以模块求值发生在
// 装配之前 —— 但如果哪个宿主改成 `import type`，这两条规则会静默消失，
// 症状是「写坏配置也能存进去」。
export {
  CapabilityBindingRule,
  PollingBindingRule,
} from './rule/binding-write-rules.ts'
// 写侧**没有**本包的手写服务：`create` / `upsert` / `update` / `delete` /
// `delete-list` 全部由 `system-contract-crud` 的契约 CRUD 提供（JVM 上这 18 个
// 模型本来也是同一个 `PersistentCrudOperations`）。曾经这里导出过
// `BindingWriteService` —— 那是拆包期的过渡实现，它的判据（`deleted = 0` 预查、
// 受影响行数、`?id=` 三档文案、`jsonb` 读回序列化）现在各有归属：
// 前三条在 `system-contract-crud` 的 `contract-write.ts` + 它的用例里，
// `?id=` 在 `system-api` 的 `legacySingleParameter` / `legacyIdentifier` 里，
// `jsonb` 在 `grm-db` 的写入端口与 `contract-write` 的 `objectColumnOf()` 里。
export type { ComponentDbConnection } from './service/component-catalog-service.ts'
export type { AssemblyDbConnection } from './service/assembly-view-service.ts'
export type { EffectiveModelDbConnection } from './service/effective-model-service.ts'
// 遥测采集事件总线：宿主据此把 EVENT 模式的规则接到「latest 落库成功」之后。
// 这里只导出同步 Set/回调，不带 Node-only 依赖，可安全进浏览器入口。
export {
  emitTelemetrySampleEvent,
  subscribeTelemetrySampleEvents,
  clearTelemetrySampleListeners,
  emitObservedEventCommitted,
  subscribeObservedEventCommitted,
  clearObservedEventListeners,
  emitDeviceStatusChangeEvent,
  subscribeDeviceStatusChangeEvents,
  clearDeviceStatusChangeListeners,
} from './runtime/telemetry-event-bus.ts'
export type {
  TelemetrySampleEvent,
  TelemetrySampleValue,
  ObservedEventCommitted,
  DeviceStatusChangeEvent,
} from './runtime/telemetry-event-bus.ts'
// 原生事件的写入结果类型也对外提供：worker 与测试夹具按同一形状判断守卫拒绝。
export type { AppendObservedEventResult } from './runtime/telemetry-store.ts'
// 驱动目录由 `@zjarlin/iot-driver-ui/backend/catalog` 实现。
//
// `/iot/driver` 的**端点**也随驱动域搬走了（`@zjarlin/iot-driver-ui/controllers`），
// 所以这里是「数据再导出」而不是「路由再挂一遍」：同一条路径只能有一个属主，
// `routeAppsOf()` 的冲突检测会拦住第二个。
export {
  allDrivers,
  driversOf,
  protocolDriftOf,
  visibleDrivers,
  visibleDriversOf,
} from '@zjarlin/iot-driver-ui/backend/catalog'
export { genericSchemas, listCapabilities } from '@zjarlin/iot-driver-ui/backend/catalog'
// worker 实现刻意不从这里导出：本入口会进浏览器产物，而 plc4x-ts 依赖 node:net、
// mqtt-ts 依赖 mqtt.js（两者都是 Node-only 协议包，只从 `@zjarlin/*-ts/backend` 取）。
// 独立进程请从 `@zjarlin/iot-device-ui/backend/worker` 导入。
export {
  IOT_ASSEMBLY_ENTITIES,
  IotNode,
  IotComponentCatalog,
  IotModelDocument,
  IotComponentInstance,
  IotAssemblyState,
  IotConnection,
  IotInteractionInstance,
  IotInteractionBinding,
  IotAggregateLatest,
  IotAggregateTelemetry,
  IotConnectionCollectionState,
  IotObservedEvent,
  IotOperation,
  IotDriverBinding,
  IotThingBinding,
} from './assembly-entities.ts'
export type {
  ComponentDefinitionView,
  ModelDocumentView,
  ProtocolConfiguration,
  ComponentSaveInput,
  ModelPublishInput,
} from './model/component-model.ts'
