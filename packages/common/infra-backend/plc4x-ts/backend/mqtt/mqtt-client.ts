/** MQTT 协议客户端：按 driverId `mqtt` 匹配，创建独立会话。 */
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '../../shared/device/index.ts'
import { parseBrokerSettings } from '../../shared/mqtt/broker-settings.ts'
import { MqttSession } from './mqtt-session.ts'

export function createMqttDeviceClient(): DeviceClient {
  return {
    driverIds: ['mqtt'],
    supportsFrames: true,
    supportsEvents: true,
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      const settings = parseBrokerSettings(connection)
      return new MqttSession({
        ...settings,
        // 调用方（DeviceClientRuntime）显式传入的超时优先于连接串默认值。
        connectTimeoutMs: timeoutMs > 0 ? timeoutMs : settings.connectTimeoutMs,
      })
    },
  }
}
