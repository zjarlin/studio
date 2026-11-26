/**
 * IoT 装配功能包的后端半边入口。
 *
 * 已覆盖「组件库抽屉」的 `/iot/component` 七个端点、装配工作台的装配视图/
 * 模型（含发布/删除）/驱动/连接清单/有效物模型、装配保存/停用/试读/设备操作，
 * 运行时 latest/status/history/history-page/statistics/buckets/events/operations，
 * 以及协议接入的 capabilities / 两类绑定分页 / 两份通用 schema。
 * `/thing/**` 的三条请求-响应子资源也已迁移：属性值直读/写入（`GET`/`PUT
 * /thing/properties/{key}`）与动作调用（`POST /thing/actions/{key}`）。
 * 仍缺 `GET /thing/events/{key}`：那是 **SSE 长连接**（Kotlin 里是 `delay(1000)` 的
 * 无限轮询 + `text/event-stream`），不是请求-响应，本轮没做 —— 缺口登记在
 * `docs/features/ts-backend-migration/migration-ledger.md` 的「部分移植缺口」。
 *
 * 同目录 `runtime/**` 另提供纯 TS 采集/控制 worker（驱动映射、地址转换、
 * plc4x-ts 会话、样本落库、指令领单与回写），由 `backend-ts/src/worker.ts`
 * 作为独立进程装配，不在此暴露 HTTP 端点。
 *
 * 前端半边（`frontend/**` 与 `shared/api.ts` 的 HTTP 适配器）仍由 `ui` 的 vue-tsc
 * 与 Vite 检查：API 默认实现住在 `shared/`，不在这个目录里，`backend/` 只放服务端实现。
 */
export { ComponentController } from './controller/component-controller.ts'
export {
  AssemblyDeviceController,
  AssemblyProductController,
  AssemblyRoutes,
} from './controller/assembly-controller.ts'
export {
  DriverBindingController,
  DriverController,
  IngestionApiController,
  IngestionRoutes,
  ThingBindingController,
} from './controller/ingestion-controller.ts'
export { ComponentCatalogService } from './service/component-catalog-service.ts'
export { AssemblyViewService } from './service/assembly-view-service.ts'
export { AssemblyWriteService } from './service/assembly-write-service.ts'
export type { AssemblyWriteDbConnection } from './service/assembly-write-service.ts'
export { EffectiveModelService } from './service/effective-model-service.ts'
export { TelemetryQueryService } from './service/telemetry-query-service.ts'
export { DEVICE_PREVIEW } from './service/telemetry-query-service.ts'
export type { PropertyStatistics, BucketStatistics, DevicePreview } from './service/telemetry-query-service.ts'
export { OperationExecutionService } from './service/operation-execution-service.ts'
export type { OperationKind, OperationDbConnection } from './service/operation-execution-service.ts'
export { ThingDescriptionService } from './service/thing-description-service.ts'
export { BindingPageService } from './service/binding-page-service.ts'
export { BindingWriteService } from './service/binding-write-service.ts'
export type { BindingKind, BindingWriteInput, SavedId } from './service/binding-write-service.ts'
export type { ComponentDbConnection } from './service/component-catalog-service.ts'
export type { AssemblyDbConnection } from './service/assembly-view-service.ts'
export type { EffectiveModelDbConnection } from './service/effective-model-service.ts'
export { allDrivers, visibleDrivers } from './driver-catalog.ts'
export { listCapabilities, genericSchemas } from './capability-catalog.ts'
// worker 实现刻意不从这里导出：本入口会进浏览器产物，而 plc4x-ts 依赖 node:net、
// mqtt-ts 依赖 mqtt.js（两者都是 Node-only 协议包，只从 `@zjarlin/*-ts/backend` 取）。
// 独立进程请从 `@zjarlin/iot-assembly-ui/backend/worker` 导入。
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
} from './entities.ts'
export type {
  ComponentDefinitionView,
  ModelDocumentView,
  ProtocolConfiguration,
  ComponentSaveInput,
  ModelPublishInput,
} from './model/component-model.ts'
