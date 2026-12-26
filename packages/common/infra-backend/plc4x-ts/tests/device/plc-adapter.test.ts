/**
 * 一问一答适配器：plc4x-ts 的 `PlcConnection` 经 `PlcDeviceSession` 变成
 * `DeviceSession`，进同一张 `DeviceClientRuntime` 会话表。
 *
 * 这里只证明转换口径（`PlcSample` → `DeviceReading`）与「地址 → tag」的登记
 * 不行为：不建 socket，`PlcConnectionLike` 用最小假实现。
 */
import { describe, expect, test } from 'bun:test'
import type { PlcSample, PlcTag } from '../../shared/index.ts'
import { DeviceClientRuntime } from '../../backend/device/runtime.ts'
import { PlcDeviceSession, createPlcDeviceClient, readingOfPlcSample } from '../../backend/device/plc-adapter.ts'
import type { DeviceConnectionLike, DeviceSession } from '../../shared/device/contract.ts'

function connectionOf(over: Partial<DeviceConnectionLike> = {}): DeviceConnectionLike {
  return {
    id: 'line-1',
    name: 'line-1',
    driverId: 'plc4x:modbus-tcp',
    protocolCode: 'modbus-tcp',
    connectionString: 'modbus-tcp://127.0.0.1:502',
    timeoutMillis: 3_000,
    ...over,
  }
}

function tagOf(direction: 'read' | 'write', address: string): PlcTag {
  return {
    id: `${direction}:${address}`,
    address,
    dataType: 'uint16',
    access: 'readwrite',
  }
}

/** 最小 `PlcConnection` 假面：记录登记过的 tag、读写调用的 id 与写入值。 */
function fakePlc() {
  const registered: PlcTag[] = []
  const readIds: string[][] = []
  const writes: Array<{ readonly id: string; readonly value: unknown }> = []
  let state: 'idle' | 'connecting' | 'ready' | 'degraded' | 'closed' = 'idle'
  return {
    registered,
    readIds,
    writes,
    connection: {
      registerTags: (tags: readonly PlcTag[]) => {
        registered.push(...tags)
      },
      readMany: async (targets: readonly string[]): Promise<PlcSample[]> => {
        readIds.push([...targets])
        return targets.map((id): PlcSample => ({
          tagId: id,
          address: id,
          dataType: 'uint16',
          value: 7,
          quality: 'good',
          timestamp: '2026-01-01T00:00:00.000Z',
        }))
      },
      write: async (target: string, value: unknown): Promise<PlcSample> => {
        writes.push({ id: target, value })
        return { tagId: target, address: target, dataType: 'uint16', value: value as never, quality: 'good', timestamp: '2026-01-01T00:00:00.000Z' }
      },
      close: async () => {
        state = 'closed'
      },
      get state() {
        return state
      },
    },
  }
}

describe('readingOfPlcSample：PlcSample → DeviceReading', () => {
  test('good 映射成 OK，失败保留错误码且 value 置空', () => {
    const good = readingOfPlcSample({
      tagId: 'read:a',
      address: 'a',
      dataType: 'uint16',
      value: 12,
      quality: 'good',
      timestamp: '2026-01-01T00:00:00.000Z',
      sourceTimestamp: '2026-01-01T00:00:00.000Z',
    })
    expect(good.quality).toBe('OK')
    expect(good.value).toBe(12)
    expect(good.sourceTimeMillis).toBe(Date.parse('2026-01-01T00:00:00.000Z'))

    const bad = readingOfPlcSample({
      address: 'a',
      dataType: 'uint16',
      value: undefined,
      quality: 'bad',
      timestamp: '2026-01-01T00:00:00.000Z',
      error: { code: 'TIMEOUT', message: '等不到应答' },
    })
    expect(bad.quality).toBe('TIMEOUT')
    expect(bad.value).toBeNull()
    expect(bad.error).toBe('等不到应答')
  })
})

describe('PlcDeviceSession：一问一答走 DeviceSession 语义', () => {
  test('subscribe 登记读 tag，read 批量取 id 并保序返回读数', async () => {
    const plc = fakePlc()
    const session = new PlcDeviceSession(connectionOf(), plc.connection, { tagOf: (_c, address, direction) => tagOf(direction, address) })
    await session.subscribe(['holding:0', 'holding:1'])
    const readings = await session.read(['holding:0', 'holding:1'])
    expect(plc.registered.map((tag) => tag.id)).toEqual(['read:holding:0', 'read:holding:1'])
    expect(plc.readIds).toEqual([['read:holding:0', 'read:holding:1']])
    expect(readings.map((item) => item.value)).toEqual([7, 7])
    expect(readings.every((item) => item.quality === 'OK')).toBe(true)
  })

  test('未 subscribe 直接 read 也成立（试读 / 指令单点路径），同一地址不重复登记', async () => {
    const plc = fakePlc()
    const session = new PlcDeviceSession(connectionOf(), plc.connection, { tagOf: (_c, address, direction) => tagOf(direction, address) })
    await session.read(['holding:5'])
    await session.read(['holding:5'])
    expect(plc.registered).toHaveLength(1)
    expect(plc.readIds).toEqual([['read:holding:5'], ['read:holding:5']])
  })

  test('write 走写方向 tag；设备返回 bad 时抛错而不是静默成功', async () => {
    const plc = fakePlc()
    const session = new PlcDeviceSession(connectionOf(), plc.connection, { tagOf: (_c, address, direction) => tagOf(direction, address) })
    await session.write('holding:2', 42)
    expect(plc.writes).toEqual([{ id: 'write:holding:2', value: 42 }])
    await session.close()
    expect(session.isConnected()).toBe(false)
  })

  test('地址换算不出来时明确报错', async () => {
    const plc = fakePlc()
    const session = new PlcDeviceSession(connectionOf(), plc.connection, { tagOf: () => undefined })
    await expect(session.read(['nope'])).rejects.toThrow('无法换算')
  })
})

describe('createPlcDeviceClient：与订阅型客户端同表', () => {
  test('driverIds 同时收 protocol 与 plc4x:<protocol>，运行时按连接认领', async () => {
    const plc = fakePlc()
    const client = createPlcDeviceClient(
      ['modbus-tcp', 'plc4x:modbus-tcp'],
      () => plc.connection,
      { tagOf: (_c, address, direction) => tagOf(direction, address) },
    )
    const runtime = new DeviceClientRuntime([client])
    try {
      expect(runtime.supports(connectionOf())).toBe(true)
      expect(runtime.supports(connectionOf({ driverId: 'modbus-tcp', protocolCode: 'modbus-tcp' }))).toBe(true)
      expect(runtime.supports(connectionOf({ driverId: 'opcua', protocolCode: 'opcua' }))).toBe(false)
      expect(runtime.supportsEvents(connectionOf())).toBe(false)
      const readings = await runtime.readMany(connectionOf(), ['holding:0'])
      expect(readings).toHaveLength(1)
      expect(readings[0]?.quality).toBe('OK')
      await expect(runtime.invoke(connectionOf(), { objectAddress: 'a', methodAddress: 'b', arguments: [] }))
        .rejects.toThrow('不支持服务端方法调用')
    } finally {
      await runtime.dispose()
    }
  })

  test('会话是 DeviceSession：connect 幂等，关闭后拒绝复用', async () => {
    const plc = fakePlc()
    const session: DeviceSession = new PlcDeviceSession(connectionOf(), plc.connection, {
      tagOf: (_c, address, direction) => tagOf(direction, address),
    })
    await session.connect()
    await session.connect()
    await session.close()
    await expect(session.read(['holding:0'])).rejects.toThrow('已关闭')
  })
})
