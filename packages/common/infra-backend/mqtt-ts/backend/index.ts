/**
 * 协议层 Node 半边入口：会话、客户端与连接运行时。
 *
 * 依赖 mqtt.js，只能由 Node/Bun 进程导入；浏览器侧只从 `./shared` 取类型与纯函数。
 */
export { MqttSession } from './mqtt-session.ts'
export { createMqttDeviceClient } from './mqtt-client.ts'
export { DeviceClientRuntime } from './runtime.ts'
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceReading,
  DeviceSession,
  BrokerSettings,
  TopicAddress,
  MessageFrame,
} from '../shared/index.ts'
