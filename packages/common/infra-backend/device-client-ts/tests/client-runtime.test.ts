/**
 * 统一运行时 `ClientRuntime`：一个 `DeviceClientRuntime` 同时认领
 * 订阅型客户端与 plc4x-ts 的全部一问一答驱动。
 *
 * 不建 socket：只读能力分派、驱动注册表与运行期源码驱动同步。
 */
import { describe, expect, test } from 'bun:test'
import { ClientRuntime } from '../backend/client-runtime.ts'
import type { DeviceClient, DeviceConnectionLike } from '../shared/contract.ts'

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

function stubClient(driverIds: readonly string[]): DeviceClient {
  return {
    driverIds,
    createSession: () => ({
      connect: async () => undefined,
      subscribe: async () => undefined,
      read: async () => [],
      write: async () => undefined,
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
    const runtime = await ClientRuntime.open({ clients: [stubClient(['mqtt'],)], })
    try {
      expect(runtime.devices.supports(connectionOf('mqtt'))).toBe(true)
      // 内置注册表里的一问一答协议由适配器认领（两种 driverId 写法都认）。
      expect(runtime.devices.supports(connectionOf('plc4x:modbus-tcp'))).toBe(true)
      expect(runtime.devices.supports(connectionOf('modbus-tcp'))).toBe(true)
      expect(runtime.devices.supports(connectionOf('no-such-protocol'))).toBe(false)
      expect(runtime.protocols()).toContain('modbus-tcp')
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
