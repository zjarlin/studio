import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../../backend/device/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
  DeviceEventTypeSource,
  DeviceReading,
  DeviceSession,
} from '../../shared/device/contract.ts'

const CONNECTION: DeviceConnectionLike = {
  id: 'opcua-1',
  name: 'OPC UA',
  driverId: 'opcua',
  protocolCode: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840',
  timeoutMillis: 5_000,
}

class BrowseSession implements DeviceSession, DeviceEventTypeSource {
  connected = false
  readonly subscriptions: string[][] = []
  readonly browseCalls: Array<DeviceEventTypeBrowseOptions | undefined> = []

  constructor(private readonly exposesBrowse = true) {}

  async connect(): Promise<void> { this.connected = true }
  async subscribe(addresses: readonly string[]): Promise<void> { this.subscriptions.push([...addresses]) }
  async read(_addresses: readonly string[]): Promise<readonly DeviceReading[]> { return [] }
  async write(_address: string, _value: unknown): Promise<void> {}
  isConnected(): boolean { return this.connected }
  async close(): Promise<void> { this.connected = false }

  async browseEventTypes(options?: DeviceEventTypeBrowseOptions): Promise<DeviceEventTypeNode> {
    if (!this.exposesBrowse) throw new Error('不应调用')
    this.browseCalls.push(options)
    return {
      nodeId: options?.rootAddress ?? 'i=2041',
      browseName: 'BaseEventType',
      displayName: 'BaseEventType',
      children: [],
    }
  }
}

function client(session: BrowseSession, advertised: boolean): DeviceClient & { readonly created: () => number } {
  let created = 0
  return {
    driverIds: ['opcua'],
    supportsEventTypeBrowse: advertised,
    createSession: () => {
      created += 1
      return session
    },
    get created() { return () => created },
  }
}

describe('DeviceClientRuntime 事件类型浏览', () => {
  test('客户端未声明能力时在 ensure 前拒绝，不建链', async () => {
    const session = new BrowseSession()
    const factory = client(session, false)
    const runtime = new DeviceClientRuntime([factory])
    await expect(runtime.browseEventTypes(CONNECTION, {})).rejects.toThrow('不支持浏览事件类型')
    expect(factory.created()).toBe(0)
  })

  test('声明能力后复用共享会话，并把浏览参数交给协议层', async () => {
    const session = new BrowseSession()
    const factory = client(session, true)
    const runtime = new DeviceClientRuntime([factory])
    const tree = await runtime.browseEventTypes(CONNECTION, { rootAddress: 'ns=2;s=Alarms', maxDepth: 2 })
    expect(factory.created()).toBe(1)
    expect(session.connected).toBe(true)
    expect(session.subscriptions).toEqual([])
    expect(session.browseCalls).toEqual([{ rootAddress: 'ns=2;s=Alarms', maxDepth: 2 }])
    expect(tree.nodeId).toBe('ns=2;s=Alarms')
  })

  test('客户端声明了能力但会话没有方法时明确报错', async () => {
    const plain: DeviceSession = {
      async connect() {},
      async subscribe() {},
      async read() { return [] },
      async write() {},
      isConnected() { return true },
      async close() {},
    }
    const factory: DeviceClient = {
      driverIds: ['opcua'],
      supportsEventTypeBrowse: true,
      createSession: () => plain,
    }
    const runtime = new DeviceClientRuntime([factory])
    await expect(runtime.browseEventTypes(CONNECTION)).rejects.toThrow('不支持浏览事件类型')
  })
})
