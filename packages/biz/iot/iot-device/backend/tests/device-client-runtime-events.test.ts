/**
 * 生产组合根的**协议客户端注册**验收。
 *
 * `CollectionWorker` 的事件用例大多注入一个假 runtime，只证明「worker 拿到
 * `supportsEvents=true` 时会建订阅」。这里换成 `startWorker()` 用的同一个
 * `ClientRuntime.open()`，证明组合时真的把 MQTT / OPC UA / plc4x 的客户端都
 * 注册进去了；否则 `supportsEvents()` 恒为假，配置了原生事件也会被静默跳过。
 *
 * 不建链：只读运行时的能力分派，不起 broker 或 OPC UA 服务端。
 */
import { describe, expect, test } from 'bun:test'
import type { DeviceConnectionLike } from '@zjarlin/device-client-ts/shared'
import { createMqttDeviceClient } from '@zjarlin/mqtt-ts/backend'
import { createOpcUaDeviceClient } from '@zjarlin/opcua-ts/backend'
import { ClientRuntime } from '@zjarlin/device-client-ts/backend'

function connectionOf(over: Partial<DeviceConnectionLike>): DeviceConnectionLike {
  return {
    id: 'conn',
    name: 'conn',
    driverId: 'mqtt',
    protocolCode: 'mqtt',
    connectionString: 'mqtt:tcp://127.0.0.1:1883',
    timeoutMillis: 5_000,
    ...over,
  } as DeviceConnectionLike
}

describe('ClientRuntime：生产组合注册全部协议客户端', () => {
  test('MQTT / OPC UA / plc4x 一问一答都由运行时接管，未知协议不被误认领', async () => {
    const runtime = await ClientRuntime.open({
      clients: [createMqttDeviceClient(), createOpcUaDeviceClient()],
    })
    const devices = runtime.devices
    try {
    expect(devices.supports(connectionOf({}))).toBe(true)
    expect(devices.supports(connectionOf({
      driverId: 'opcua',
      protocolCode: 'opcua',
      connectionString: 'opc.tcp://127.0.0.1:4840',
    }))).toBe(true)
    // 一问一答协议也进同一张会话表了：Modbus 连接由 plc4x 适配出来的 DeviceClient 认领。
    expect(devices.supports(connectionOf({
      driverId: 'plc4x:modbus-tcp',
      protocolCode: 'modbus-tcp',
      connectionString: 'modbus-tcp://127.0.0.1:502',
    }))).toBe(true)
    expect(devices.supports(connectionOf({
      driverId: 'plc4x:no-such-protocol',
      protocolCode: 'no-such-protocol',
      connectionString: 'no-such-protocol://127.0.0.1:1',
    }))).toBe(false)
    } finally {
      await runtime.dispose()
    }
  })

  test('两种客户端都声明原生结构化事件能力', async () => {
    const runtime = await ClientRuntime.open({
      clients: [createMqttDeviceClient(), createOpcUaDeviceClient()],
    })
    try {
      const devices = runtime.devices
      expect(devices.supportsEvents(connectionOf({}))).toBe(true)
      expect(devices.supportsEvents(connectionOf({
        driverId: 'opcua',
        protocolCode: 'opcua',
        connectionString: 'opc.tcp://127.0.0.1:4840',
      }))).toBe(true)
    } finally {
      await runtime.dispose()
    }
  })
})
