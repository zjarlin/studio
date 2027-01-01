/**
 * 设备客户端运行时入口（Node/Bun）：采集模块的统一协议抽象。
 *
 * - 数据面：`DeviceSession` / `DeviceClient` / `DeviceReading`（`shared/contract.ts`）；
 * - 控制面：`ClientRuntime`（唯一入口，装配 plc4x 一问一答驱动 + 运行期源码驱动 + 订阅型客户端）
 *   与 `DeviceClientRuntime`（会话表）。
 *
 * 一问一答驱动走本目录的 `ClientRuntime`。MQTT / OPC UA / IEC 104 由调用方在
 * `ClientRuntime.open({ clients })` 时注入。
 */
export { DeviceClientRuntime } from './runtime.ts'
export { ClientRuntime } from './client-runtime.ts'
export type {
  ClientAddressResolver,
  ClientRuntimeDriverSource,
  ClientRuntimeOptions,
  RuntimeDriverSyncResult,
} from './client-runtime.ts'
export {
  PlcDeviceSession,
  createPlcDeviceClient,
  readingOfPlcSample,
  type PlcConnectionLike,
  type PlcDeviceConnectionOptions,
} from './plc-adapter.ts'
export {
  supportsAddressScan,
  supportsEventTypeBrowse,
  supportsEvents,
  supportsFrames,
  supportsInvoke,
  supportsWriteAck,
} from '../../shared/device/index.ts'
export type {
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSource,
  DeviceEventSubscription,
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
  DeviceEventTypeSource,
  DeviceFrame,
  DeviceFrameSource,
  DeviceFrameSubscription,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceInvokable,
  DeviceReading,
  DeviceSession,
  DeviceWriteAckOptions,
  DeviceWriteAcknowledged,
  DeviceWriteResult,
} from '../../shared/device/index.ts'
