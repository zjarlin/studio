/** 协议层纯半边：类型定义，浏览器也能 import（不碰 mqtt / opcua / node:*）。 */
export {
  supportsEventTypeBrowse,
  supportsEvents,
  supportsFrames,
  supportsInvoke,
  supportsWriteAck,
} from './contract.ts'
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
} from './contract.ts'
