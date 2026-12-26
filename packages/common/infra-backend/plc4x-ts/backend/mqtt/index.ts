/**
 * 协议层 Node 半边入口：会话、客户端与连接运行时。
 *
 * 依赖 mqtt.js，只能由 Node/Bun 进程导入；浏览器侧只从 `./shared` 取类型与纯函数。
 */
import './plc-client.ts'

export { MqttSession } from './mqtt-session.ts'
export { createMqttDeviceClient } from './mqtt-client.ts'
export { subscribeMqttEvents, type MqttEventSubscriptionOptions } from './mqtt-event-subscription.ts'
/** 运行时与通用契约从设备会话目录再导出，旧的包路径仍能引用到同一份实现。 */
export { DeviceClientRuntime } from '../device/index.ts'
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
} from '../../shared/device/index.ts'
export { FrameConsumer, FRAME_QUEUE_CAPACITY, MessageInbox, readingOf, type DeviceFrameStream } from '../../shared/mqtt/message-inbox.ts'
export type {
  BrokerSettings,
  TopicAddress,
  MessageFrame,
} from '../../shared/mqtt/index.ts'
