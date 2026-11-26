/** 协议层纯半边：类型与纯函数，浏览器也能 import（不碰 mqtt / node:*）。 */
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceReading,
  DeviceSession,
} from './contract.ts'
export { parseBrokerSettings, type BrokerSettings } from './broker-settings.ts'
export { parseTopicAddress, valueAt, payloadOf, type TopicAddress } from './topic-address.ts'
export { MessageInbox, readingOf, type MessageFrame } from './message-inbox.ts'
