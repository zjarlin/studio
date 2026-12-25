/**
 * 通用设备客户端运行时入口（Node/Bun）。
 *
 * 本包不依赖任何具体协议实现；调用方在构造 DeviceClientRuntime 时注入
 * MQTT / OPC UA 等客户端。协议实现各自依赖本包，依赖方向单向：协议包 → 通用包。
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
