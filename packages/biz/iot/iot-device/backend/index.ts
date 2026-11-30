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
  DeviceView,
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
