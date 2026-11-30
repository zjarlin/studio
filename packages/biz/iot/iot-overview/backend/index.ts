/**
 * 「IoT 概览」功能包的后端半边。
 *
 * ## 只有一条契约操作
 *
 * 首页的图表（产品/设备统计、消息趋势、设备分布）由页面自己调运行期 CRUD 的读端点；
 * 唯一需要手写的是 `CONTRACT:iotHomeStats` 的 `getDeviceStatusCount` —— 它要把
 * 一堆脏状态值（`NULL` / `on` / `online`）归并成五档，而这是 Kotlin 里的手写逻辑。
 *
 * 本包**不导出 `./controllers`**：端点由 `system-contract-crud` 的
 * `ContractOperationController` 按契约注册，谁实现由 `./operations` 的注册决定。
 * 理由与 `iot-alert` 逐字相同。
 */
export {
  DEVICE_STATUS_COUNT_OPERATION,
  HOME_STATS_CONTRACT,
} from './operations.ts'
export { deviceStatusCount } from './service/device-status-count.ts'
export { IotDeviceStatusRecord } from './model/device-status-model.ts'
export type { DeviceStatusCountView } from './model/device-status-model.ts'
