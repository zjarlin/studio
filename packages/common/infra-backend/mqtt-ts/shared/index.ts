/** 协议层纯半边：类型与纯函数，浏览器也能 import（不碰 mqtt / node:*）。 */
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceFrame,
  DeviceFrameSource,
  DeviceFrameSubscription,
  DeviceReading,
  DeviceSession,
} from '@zjarlin/device-client-ts/shared'
export { parseBrokerSettings, type BrokerSettings } from './broker-settings.ts'
export { parseTopicAddress, valueAt, payloadOf, type TopicAddress } from './topic-address.ts'
export { mqttEventDataOf, mqttEventSelectionOf, retainedFrameOf, validateMqttTopicFilter, type MqttEventSelection } from './event-data.ts'
export { FrameConsumer, FRAME_QUEUE_CAPACITY, MessageInbox, readingOf, topicMatches, type DeviceFrameStream, type MessageFrame } from './message-inbox.ts'
