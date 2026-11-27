/** MQTT 协议客户端：按 driverId `mqtt` 匹配，创建独立会话。 */
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '@zjarlin/device-client-ts/shared'
import { parseBrokerSettings } from '../shared/broker-settings.ts'
import { MqttSession } from './mqtt-session.ts'

export function createMqttDeviceClient(): DeviceClient {
  return {
    driverIds: ['mqtt'],
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      void timeoutMs // 超时已在 BrokerSettings 里按连接的 timeoutMillis 算好
      return new MqttSession(parseBrokerSettings(connection))
    },
  }
}
