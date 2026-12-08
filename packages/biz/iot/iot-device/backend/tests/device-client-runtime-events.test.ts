/**
 * 生产组合根的**协议客户端注册**验收。
 *
 * `CollectionWorker` 的事件用例大多注入一个假 runtime，只证明「worker 拿到
 * `supportsEvents=true` 时会建订阅」。这里换成 `startWorker()` 用的同一个
 * `createDeviceClientRuntime()`，证明组合时真的把 MQTT 与 OPC UA 两个客户端都
 * 注册进去了；否则 `supportsEvents()` 恒为假，配置了原生事件也会被静默跳过。
 *
 * 不建链：只读运行时的能力分派，不起 broker 或 OPC UA 服务端。
 */
import { describe, expect, test } from 'bun:test'
import type { DeviceConnectionLike } from '@zjarlin/device-client-ts/shared'
import { createDeviceClientRuntime } from '../runtime/worker.ts'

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

describe('createDeviceClientRuntime：生产组合注册两种原生事件客户端', () => {
  const devices = createDeviceClientRuntime()

  test('MQTT / OPC UA 都由运行时接管，未知协议不被误认领', () => {
    expect(devices.supports(connectionOf({}))).toBe(true)
    expect(devices.supports(connectionOf({
      driverId: 'opcua',
      protocolCode: 'opcua',
      connectionString: 'opc.tcp://127.0.0.1:4840',
    }))).toBe(true)
    expect(devices.supports(connectionOf({
      driverId: 'plc4x:modbus-tcp',
      protocolCode: 'modbus-tcp',
      connectionString: 'modbus-tcp://127.0.0.1:502',
    }))).toBe(false)
  })

  test('两种客户端都声明原生结构化事件能力', () => {
    expect(devices.supportsEvents(connectionOf({}))).toBe(true)
    expect(devices.supportsEvents(connectionOf({
      driverId: 'opcua',
      protocolCode: 'opcua',
      connectionString: 'opc.tcp://127.0.0.1:4840',
    }))).toBe(true)
  })
})
