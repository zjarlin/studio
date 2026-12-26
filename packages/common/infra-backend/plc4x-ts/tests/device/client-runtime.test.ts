/**
 * 统一运行时 `ClientRuntime`：一个 `DeviceClientRuntime` 同时认领
 * 订阅型客户端与 plc4x-ts 的全部一问一答驱动。
 *
 * 不建 socket：只读能力分派、驱动注册表与运行期源码驱动同步。
 */
import { describe, expect, test } from 'bun:test'
import { ClientRuntime } from '../../backend/device/client-runtime.ts'
import { DeviceClientRuntime } from '../../backend/device/runtime.ts'
import type { DeviceClient, DeviceConnectionLike } from '../../shared/device/contract.ts'

function connectionOf(driverId: string): DeviceConnectionLike {
  return {
    id: `conn-${driverId}`,
    name: 'conn',
    driverId,
    protocolCode: driverId.replace(/^plc4x:/, ''),
    connectionString: 'modbus-tcp://127.0.0.1:502',
    timeoutMillis: 3_000,
  }
}

/** 有真实读/写记忆的订阅型假客户端：读最后一次写入的值，写失败可注入。 */
function stubClient(driverIds: readonly string[], options: { readonly failWrite?: boolean } = {}): DeviceClient {
  const values = new Map<string, unknown>()
  return {
    driverIds,
    supportsEvents: true,
    createSession: () => ({
      connect: async () => undefined,
      subscribe: async () => undefined,
      read: async (addresses) => addresses.map((address) => ({
        value: values.get(address) ?? null,
        rawValue: values.get(address) ?? null,
        quality: values.has(address) ? 'OK' : 'NO_DATA',
      })),
      write: async (address, value) => {
        if (options.failWrite === true) throw new Error('写被拒绝')
        values.set(address, value)
      },
      isConnected: () => true,
      close: async () => undefined,
    }),
  }
}

function sourceOf(version: number, protocol = 'runtime-probe'): { readonly protocol: string; readonly source: string; readonly version: number; readonly hash: string } {
  return {
    protocol,
    version,
    hash: `hash-v${version}`,
    source: `
export default function createDriver(plc) {
  return {
    protocol: '${protocol}',
    transportKind: 'tcp',
    defaultPort: 19090,
    defaultDataFormat: 'ABCD',
    capabilities: { read: true, write: false, bitRead: false, bitWrite: false, maxBytesPerRequest: 16 },
    connectionHandshake: false,
    supportsAuth: false,
    parseAddress(raw, defaults) {
      return plc.address({ raw, offset: 0, zeroBased: true }, defaults)
    },
    convertAddress(raw) {
      return plc.point({ address: 'v${version}:' + raw, dataType: 'uint16', length: 1 })
    },
    createSession(context) {
      return plc.session({
        async connect() {},
        async read() { return new Uint8Array(2) },
        async write() {},
        close() {},
      })
    },
  }
}
`,
  }
}

describe('ClientRuntime：一问一答与订阅型同表', () => {
  test('内置 plc4x 驱动与传入的订阅型客户端都进同一张会话表', async () => {
    const runtime = await ClientRuntime.open({ clients: [stubClient(['mqtt'])] })
    try {
      // 八种写法：mqtt 两种大小写、modbus-tcp 两种 driverId 前缀、以及三种不存在的协议。
      const claimed = ['mqtt', 'MQTT', 'plc4x:modbus-tcp', 'modbus-tcp']
      for (const driverId of claimed) expect(runtime.supports(connectionOf(driverId))).toBe(true)
      for (const driverId of ['no-such-protocol', 'plc4x:no-such-protocol', 'prefix-mqtt']) {
        expect(runtime.supports(connectionOf(driverId))).toBe(false)
      }
      expect(runtime.protocols()).toContain('modbus-tcp')
      expect(runtime.supportsEvents(connectionOf('mqtt'))).toBe(true)
      // 一问一答适配器不声明事件能力：plc4x 连接不该被误判成事件通道。
      expect(runtime.supportsEvents(connectionOf('plc4x:modbus-tcp'))).toBe(false)
      expect(runtime.isConnected(connectionOf('mqtt'))).toBe(false)
    } finally {
      await runtime.dispose()
    }
  })

  test('写读走同一门面：读写同一条连接，不可写/不可认领的连接明确报错', async () => {
    const runtime = await ClientRuntime.open({ clients: [stubClient(['mqtt'])] })
    try {
      const connection = connectionOf('mqtt')
      // 未建链时读是 NO_DATA 而不是 0/空对象；写后读回同一值。
      const before = await runtime.read(connection, 'topic/a')
      expect(before).toMatchObject({ quality: 'NO_DATA', value: null })
      await runtime.write(connection, 'topic/a', 42)
      const after = await runtime.read(connection, 'topic/a')
      expect(after).toMatchObject({ quality: 'OK', value: 42 })
      await expect(runtime.write(connectionOf('no-such-protocol'), 'x', 1)).rejects.toThrow('没有可用的设备客户端')
      // 不支持方法调用的协议明确抛错，不静默成功。
      await expect(runtime.invoke(connection, { objectAddress: 'o', methodAddress: 'm', arguments: [] }))
        .rejects.toThrow('不支持服务端方法调用')
      // 写入失败要冒到调用方，不能吞成成功。
      const failing = await ClientRuntime.open({ clients: [stubClient(['mqtt'], { failWrite: true })] })
      try {
        await expect(failing.write(connectionOf('mqtt'), 'topic/b', 1)).rejects.toThrow('写被拒绝')
      } finally {
        await failing.dispose()
      }
    } finally {
      await runtime.dispose()
    }
  })

  test('fromDevices：只包一张会话表的壳，驱动面不可用但读/写/能力分派照常', async () => {
    const runtime = ClientRuntime.fromDevices(new DeviceClientRuntime([stubClient(['mqtt'])]))
    try {
      expect(runtime.protocols()).toEqual([])
      expect(runtime.describeDrivers()).toEqual([])
      expect(runtime.driverOf('modbus-tcp')).toBeUndefined()
      expect(runtime.supports(connectionOf('mqtt'))).toBe(true)
      expect(runtime.supports(connectionOf('plc4x:modbus-tcp'))).toBe(false)
      await runtime.write(connectionOf('mqtt'), 'topic/c', 'x')
      expect((await runtime.read(connectionOf('mqtt'), 'topic/c')).value).toBe('x')
      await expect(runtime.probe('modbus-tcp://127.0.0.1:502')).rejects.toThrow('不装配驱动')
      await expect(runtime.syncRuntimeDrivers([sourceOf(1)])).rejects.toThrow('不装配驱动')
    } finally {
      await runtime.dispose()
    }
  })

  test('运行期源码驱动装进同一运行时：新协议立刻被认领，撤掉后不再认领', async () => {
    const runtime = await ClientRuntime.open({
      addresses: {
        tagOf: (_connection, _address, direction) => ({
          id: `${direction}:x`,
          address: '0',
          dataType: 'uint16',
          access: 'readwrite',
        }),
      },
    })
    try {
      const added = await runtime.syncRuntimeDrivers([sourceOf(1)])
      expect(added).toEqual({ added: ['runtime-probe'], replaced: [], removed: [], failed: [] })
      expect(runtime.devices.supports(connectionOf('plc4x:runtime-probe'))).toBe(true)
      expect(runtime.driverOf('runtime-probe')).toBeDefined()

      const removed = await runtime.syncRuntimeDrivers([])
      expect(removed).toEqual({ added: [], replaced: [], removed: ['runtime-probe'], failed: [] })
      expect(runtime.devices.supports(connectionOf('plc4x:runtime-probe'))).toBe(false)
      expect(runtime.driverOf('runtime-probe')).toBeUndefined()
    } finally {
      await runtime.dispose()
    }
  })

  test('同一协议换版：新驱动的地址换算立即生效', async () => {
    const runtime = await ClientRuntime.open()
    try {
      await runtime.syncRuntimeDrivers([sourceOf(1)])
      expect(runtime.driverOf('runtime-probe')?.convertAddress?.('x', 'read')?.address).toBe('v1:x')
      const replaced = await runtime.syncRuntimeDrivers([sourceOf(2)])
      expect(replaced).toEqual({ added: [], replaced: ['runtime-probe'], removed: [], failed: [] })
      expect(runtime.driverOf('runtime-probe')?.convertAddress?.('x', 'read')?.address).toBe('v2:x')
    } finally {
      await runtime.dispose()
    }
  })

  test('坏源码只记失败，同一批其它驱动保留', async () => {
    const runtime = await ClientRuntime.open()
    try {
      await runtime.syncRuntimeDrivers([sourceOf(1)])
      const result = await runtime.syncRuntimeDrivers([
        sourceOf(1),
        { protocol: 'bad', version: 1, hash: 'h', source: 'export default function ( {' },
      ])
      expect(result.failed).toHaveLength(1)
      expect(result.failed[0]?.protocol).toBe('bad')
      expect(runtime.driverOf('runtime-probe')).toBeDefined()
    } finally {
      await runtime.dispose()
    }
  })
})
