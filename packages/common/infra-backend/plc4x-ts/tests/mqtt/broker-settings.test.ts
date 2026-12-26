import { describe, expect, test } from 'bun:test'
import { parseBrokerSettings } from '../../shared/mqtt/broker-settings.ts'
import type { DeviceConnectionLike } from '../../shared/device/index.ts'

function connection(connectionString: string): DeviceConnectionLike {
  return {
    id: 'mqtt-1',
    name: 'mqtt-1',
    driverId: 'mqtt',
    protocolCode: 'mqtt',
    connectionString,
    timeoutMillis: 0,
  }
}

describe('BrokerSettings 写回执超时参数', () => {
  test('缺省为 5 秒', () => {
    const settings = parseBrokerSettings(connection('mqtt:tcp://127.0.0.1:1883'))
    expect(settings.ackTimeoutMs).toBe(5_000)
  })

  test('可按连接串配置 0 到 30000 毫秒', () => {
    const settings = parseBrokerSettings(
      connection('mqtt:tcp://127.0.0.1:1883?qos=1&ack-timeout-ms=12000'),
    )
    expect(settings.ackTimeoutMs).toBe(12_000)
    const disabled = parseBrokerSettings(connection('mqtt:tcp://127.0.0.1:1883?ack-timeout-ms=0'))
    expect(disabled.ackTimeoutMs).toBe(0)
  })

  test('越界或非整数时报明确错误', () => {
    expect(() => parseBrokerSettings(connection('mqtt:tcp://127.0.0.1:1883?ack-timeout-ms=30001')))
      .toThrow(/ack-timeout-ms/)
    expect(() => parseBrokerSettings(connection('mqtt:tcp://127.0.0.1:1883?ack-timeout-ms=1.5')))
      .toThrow(/ack-timeout-ms/)
  })
})
