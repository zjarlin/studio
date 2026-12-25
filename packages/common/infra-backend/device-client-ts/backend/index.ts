/**
 * 设备客户端运行时入口（Node/Bun）：采集模块的统一协议抽象。
 *
 * - 数据面：`DeviceSession` / `DeviceClient` / `DeviceReading`（`shared/contract.ts`）；
 * - 控制面：`ClientRuntime`（唯一入口，装配 plc4x 一问一答驱动 + 运行期源码驱动 + 订阅型客户端）
 *   与 `DeviceClientRuntime`（会话表）。
 *
 * 本包只直接依赖 `@zjarlin/plc4x-ts`（一问一答驱动适配）；MQTT / OPC UA / IEC104 等
 * 协议包单向依赖本包，由调用方在 `ClientRuntime.open({ clients })` 时注入。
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
  supportsEventTypeBrowse,
  supportsEvents,
  supportsFrames,
  supportsInvoke,
  supportsWriteAck,
} from '../shared/index.ts'
export type {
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
} from '../shared/index.ts'
