/**
 * `/iot/driver` 与驱动域能力的**后端入口**（`@zjarlin/iot-driver-ui/backend`）。
 *
 * 三块，按「谁产生、谁消费」分开：
 *
 * | 出口 | 内容 | 谁在用 |
 * | --- | --- | --- |
 * | `./backend/catalog` | 设备协议目录（下拉 + 连接参数）、编解码能力清单 | 组件库、装配工作台、驱动目录 |
 * | `./backend/mapping` | 平台 `driverId` → `plc4x-ts` 协议与连接参数 | 装配 worker、地址转换、试读 |
 * | `./backend` （本文件） | 上面两块 + 控制器与试连端口 | 宿主（`backend-ts`） |
 *
 * ## 这个入口**可以**进浏览器产物
 *
 * 与 `iot-assembly/backend/index.ts` 同一判据：本文件只 import 纯数据与纯类型
 * （`plc4x-ts` 的 `BUILTIN_DRIVERS` 与 `shared/` 的纯函数），**不** import
 * `node:net` / 串口 / `mqtt.js`。`plc4x-ts` 的 `backend/index.ts` 才是那个带 socket 的
 * 入口，而驱动的 `BUILTIN_DRIVERS` 与 `describeDriverRegistry()` 虽然住在 `backend/`，
 * 却只依赖驱动**声明**（`contract.ts` 的纯类型 + 各 `drivers/*.ts` 的元数据）。
 *
 * 这一点有实测支撑：`iot-assembly` 的 `backend/index.ts` 已经在浏览器侧被 import
 * （它的 `AssemblyViewService` 被前端「进程内后端」形态复用），而它同样 import 了
 * 同一份目录。若这里不小心引入 socket，症状是 Vite 打包直接报 `node:net` 解析失败。
 *
 * ## 为什么试连端口（`PLC_PROBE`）也在这里导出
 *
 * 兑现方是宿主（采集 worker 那一侧），消费方是 `/iot/driver/test` 端点。端口契约
 * 与端点同住一个包，宿主才不需要认识驱动包内部的 controller 文件名。
 */
export {
  allDrivers,
  builtinDriverDescriptors,
  connectionSupportsEvents,
  driverDescriptorsWithRuntime,
  driversOf,
  driversWithRuntime,
  protocolDriftOf,
  visibleDrivers,
  visibleDriversOf,
} from './catalog.ts'
export { genericSchemas, listCapabilities } from './catalog.ts'
// 驱动配置只读校验（`POST /iot/driver/config/validate`）。接入面板的
// `POST /iot/ingestion/config/validate` 与写侧 `CapabilityBindingRule` 都复用这一份，
// 三者读的是同一个 Kotlin `DriverConfigValidator.validate()` 的判据。
export {
  DriverConfigValidationService,
  driverConfigValidationInputOf,
  validateDriverConfig,
  type DriverConfigValidationInput,
  type DriverConfigValidationResult,
} from './config-validation.ts'
export { checkDriverHealth, type DriverHealthCheckResult } from './health-check.ts'
export { decodeGatewayTelemetry } from './mapping/gateway-codec.ts'
// 协议报文预览（`/iot/{driver,ingestion}/{decode,encode}-preview` 的唯一实现）。
// 接入包从中直接取纯函数与请求体入口，路由层只保留一层薄壳。
export {
  previewDriverPayload,
  receiveDriverPreviewBody,
  type DriverPreviewBody,
  type DriverPreviewMode,
} from './preview.ts'
export {
  TelemetryInputError,
  decodeJsonTelemetry,
  decodePayloadBytes,
  decodePayloadText,
  pathAt,
  toJsonTelemetryConfig,
  type JsonTelemetryConfig,
  type JsonTelemetryEvent,
  type JsonTelemetryMapping,
  type JsonTimestampUnit,
} from './mapping/json-telemetry.ts'
export {
  PLC4X_PROTOCOLS,
  UnsupportedDriverError,
  byteOrderToFormat,
  connectionOptionsOf,
  resolvePlcDriver,
  runtimeDriverOfSource,
  runtimeProtocolOf,
} from './mapping.ts'
export type { PlcProtocol, ResolvedDriver, RuntimeDriverShape } from './mapping.ts'
export { PLC_PROBE, resolvePlcProbe } from './probe.ts'
export type { PlcProbe } from './probe.ts'
export { DriverController } from './controller/driver-controller.ts'

export { DriverHostPortImpl } from './host-port.ts'
