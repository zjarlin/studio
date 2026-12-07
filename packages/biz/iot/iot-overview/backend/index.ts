/**
 * 「IoT 概览」功能包的后端半边。
 *
 * ## 一条契约操作 + 一条自有端点
 *
 * `CONTRACT:iotHomeStats` 的 `getDeviceStatusCount` 由 `./operations` 注册，契约
 * 本身是 studio 从 JVM 元数据生成的，不手改；新端点 `GET /iot/home/dashboard` 由本包
 * 自己的 `./controllers` 贡献（宿主生成物按 exports 自动装载）。
 *
 * 首页的产品/设备分类统计、状态分布都走 dashboard；旧的上下行消息量没有生产者，
 * 已从页面与共享契约中移除。
 */
export {
  DEVICE_STATUS_COUNT_OPERATION,
  HOME_STATS_CONTRACT,
} from './operations.ts'
export { deviceStatusCount } from './service/device-status-count.ts'
export { IotDeviceStatusRecord } from './model/device-status-model.ts'
export type { DeviceStatusCountView } from './model/device-status-model.ts'
export { DashboardService, OverviewController } from './controller/overview-controller.ts'
export { CONTROLLERS } from './controllers.ts'
export { dashboardOf, statusViewOf } from './service/home-dashboard.ts'
export type { DashboardQuery } from './service/home-dashboard.ts'
export { countRuntimeStatuses, runtimeStatusesOf } from './service/runtime-status.ts'
export type { RuntimeDeviceStatus } from './service/runtime-status.ts'
export type { HomeDashboardView, RuntimeStatusClass } from './model/overview-model.ts'
