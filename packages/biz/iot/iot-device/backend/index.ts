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
export { AssetReadService } from './service/asset-read.ts'
export type { AssetDbConnection } from './service/asset-read.ts'
export { AssetWriteService } from './service/asset-write.ts'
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
  AssetPage,
  ProductView,
  DeviceView,
  CategoryView,
  CategoryTreeNode,
  DeviceAssemblyView,
  TreeMoveInput,
  TreeParentInput,
  DeviceProductAssignment,
} from './model/asset-model.ts'
