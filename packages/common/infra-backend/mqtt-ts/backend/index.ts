/**
 * 协议层 Node 半边入口：会话、客户端与连接运行时。
 *
 * 依赖 mqtt.js，只能由 Node/Bun 进程导入；浏览器侧只从 `./shared` 取类型与纯函数。
 */
export { MqttSession } from './mqtt-session.ts'
export { createMqttDeviceClient } from './mqtt-client.ts'
export { subscribeMqttEvents, type MqttEventSubscriptionOptions } from './mqtt-event-subscription.ts'
// 运行时与四个通用契约从 device-client-ts 重导出，保持消费方 import 路径不变。
export { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceFrame,
  DeviceFrameSource,
  DeviceFrameSubscription,
  DeviceReading,
  DeviceSession,
  DeviceWriteAckOptions,
  DeviceWriteAcknowledged,
  DeviceWriteResult,
} from '@zjarlin/device-client-ts/shared'
export { FrameConsumer, FRAME_QUEUE_CAPACITY, MessageInbox, readingOf, type DeviceFrameStream } from '../shared/message-inbox.ts'
export type {
  BrokerSettings,
  TopicAddress,
  MessageFrame,
} from '../shared/index.ts'
