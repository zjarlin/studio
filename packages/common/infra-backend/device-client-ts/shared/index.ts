/** 协议层纯半边：类型定义，浏览器也能 import（不碰 mqtt / opcua / node:*）。 */
export { supportsInvoke } from './contract.ts'
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceInvokable,
  DeviceReading,
  DeviceSession,
} from './contract.ts'
