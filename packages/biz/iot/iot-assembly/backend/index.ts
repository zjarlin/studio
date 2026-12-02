/**
 * IoT 装配功能包的后端半边入口。
 *
 * 已覆盖「组件库抽屉」的 `/iot/component` 七个端点、装配工作台的装配视图/
 * 模型（含发布/删除）/驱动/连接清单/有效物模型、装配保存/停用/试读/设备操作，
 * 运行时 latest/status/history/history-page/statistics/buckets/events/operations，
 * 以及协议接入的 capabilities / 两类绑定分页 / 两份通用 schema。
 * `/thing/**` 四条子资源都已迁移：属性值直读/写入（`GET`/`PUT
 * /thing/properties/{key}`）、动作调用（`POST /thing/actions/{key}`）与事件流
 * （`GET /thing/events/{key}`，`text/event-stream` + 每秒一批 + `: heartbeat`）。
 * 这四条都声明 `detail.rawResponse`：响应体就是值/流本身，套上统一信封会让
 * `0` / `false` / `""` 变成 `{"code":0,"data":0}`、让 SSE 的 `content-type`
 * 变成 `application/json`（浏览器 `EventSource` 直接拒收）。
 *
 * OPC UA 证书上传（`POST /iot/opcua/certificates/upload`）也已补齐：证书经
 * `SecretTextCipher`（与 JVM 逐字节兼容的 JWE）加密后写入平台共享对象存储，
 * 响应回 `cert://<key>` 引用。剩下只有节点草稿拦截器一条，缺口逐条登记在
 * `docs/features/ts-backend-migration/migration-ledger.md` 的「部分移植缺口」。
 * 三块**与 HTTP 无关**的后台能力已补齐，都不在这个入口里 —— 它们与采集循环同属
 * worker 侧，从 `./worker` 导出（见那里的说明）：
 *
 * - 聚合留存清理（`pruneAggregates` / `startRetention`）；
 * - 历史数据线性拟合压缩（`compressHistory` / `HistoryCompressionBuffer`），
 *   已接进 `RuntimeTelemetryStore.append()` 的历史写入路径；
 * - 白皮书数值常量（`HISTORY_MAX_PENDING` 等），供压缩缓冲与前端表单共用同一份。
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
export {
  DriverBindingController,
  IngestionApiController,
  IngestionRoutes,
  ThingBindingController,
} from './controller/ingestion-controller.ts'
export { ComponentCatalogService } from './service/component-catalog-service.ts'
export { AssemblyViewService } from './service/assembly-view-service.ts'
export { compileAssemblyPlan } from './service/assembly-plan.ts'
export type { AssemblyPlan, PlanInteraction } from './service/assembly-plan.ts'
export { AssemblyWriteService } from './service/assembly-write-service.ts'
export type { AssemblyWriteDbConnection } from './service/assembly-write-service.ts'
export { EffectiveModelService } from './service/effective-model-service.ts'
export { TelemetryQueryService } from './service/telemetry-query-service.ts'
export { DEVICE_PREVIEW } from './service/telemetry-query-service.ts'
export type { PropertyStatistics, BucketStatistics, DevicePreview } from './service/telemetry-query-service.ts'
export { OperationExecutionService } from './service/operation-execution-service.ts'
export type { OperationKind, OperationDbConnection } from './service/operation-execution-service.ts'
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
} from './runtime/telemetry-event-bus.ts'
export type { TelemetrySampleEvent } from './runtime/telemetry-event-bus.ts'
// 驱动目录的实现在 `@zjarlin/iot-driver-ui/backend/catalog`（拆包：驱动域归驱动包）。
// 本处只再导出，保持装配侧既有的 `@zjarlin/iot-assembly-ui/backend` 导入面不变。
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
