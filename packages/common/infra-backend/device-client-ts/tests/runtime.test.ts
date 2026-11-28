import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../backend/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceReading,
  DeviceSession,
} from '../shared/contract.ts'

interface Deferred<T> {
  readonly promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

class FakeSession implements DeviceSession {
  connected = false
  closed = false
  readonly subscriptions: string[][] = []

  constructor(
    private readonly gate?: Deferred<void>,
    private readonly failConnect = false,
  ) {}

  async connect(): Promise<void> {
    if (this.gate !== undefined) await this.gate.promise
    if (this.failConnect) throw new Error('建链失败')
    this.connected = true
  }

  async subscribe(addresses: readonly string[]): Promise<void> {
    this.subscriptions.push([...addresses])
  }

  async read(_addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    return []
  }

  async write(_address: string, _value: unknown): Promise<void> {
    if (!this.isConnected()) throw new Error('会话已关闭')
  }

  isConnected(): boolean {
    return this.connected && !this.closed
  }

  async close(): Promise<void> {
    this.closed = true
  }
}

class FakeClient implements DeviceClient {
  readonly driverIds = ['fake']
  readonly sessions: FakeSession[] = []

  constructor(
    private readonly gate?: Deferred<void>,
    private readonly failFirst = false,
  ) {}

  createSession(_connection: DeviceConnectionLike, _timeoutMs: number): DeviceSession {
    const session = new FakeSession(this.gate, this.failFirst && this.sessions.length === 0)
    this.sessions.push(session)
    return session
  }
}

function connection(overrides: Partial<DeviceConnectionLike> = {}): DeviceConnectionLike {
  return {
    id: 'c1',
    name: 'c1',
    driverId: 'fake',
    protocolCode: 'fake',
    connectionString: 'broker:1883',
    timeoutMillis: 1_000,
    ...overrides,
  }
}

describe('DeviceClientRuntime 并发建链', () => {
  test('同一 id 的 20 次并发 ensure 只建一个会话、只订阅一次', async () => {
    const gate = deferred<void>()
    const client = new FakeClient(gate)
    const runtime = new DeviceClientRuntime([client])

    const calls = Array.from({ length: 20 }, () => runtime.ensure(connection(), ['a', 'b']))
    expect(client.sessions.length).toBe(1)

    gate.resolve()
    const sessions = await Promise.all(calls)
    expect(new Set(sessions).size).toBe(1)
    expect(client.sessions[0].subscriptions).toEqual([['a', 'b']])
  })

  test('连接参数变化会关闭旧会话并新建', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])

    const first = await runtime.ensure(connection(), ['a'])
    const second = await runtime.ensure(connection({ connectionString: 'broker2:1883' }), ['a'])

    expect(first).not.toBe(second)
    expect((first as FakeSession).closed).toBe(true)
    expect((second as FakeSession).closed).toBe(false)
  })

  test('建链过程中 close 不留下已关闭会话，也不让会话回填', async () => {
    const gate = deferred<void>()
    const client = new FakeClient(gate)
    const runtime = new DeviceClientRuntime([client])

    const pending = runtime.ensure(connection(), ['a'])
    const closing = runtime.close('c1')
    gate.resolve()

    await expect(pending).rejects.toThrow(/已关闭/)
    await closing
    expect(client.sessions).toHaveLength(1)
    expect(client.sessions[0].closed).toBe(true)

    const next = await runtime.ensure(connection(), ['a'])
    expect(next).not.toBe(client.sessions[0])
    expect(next.isConnected()).toBe(true)
  })

  test('建链失败会清理状态，下一次 ensure 可以重试', async () => {
    const client = new FakeClient(undefined, true)
    const runtime = new DeviceClientRuntime([client])

    await expect(runtime.ensure(connection(), ['a'])).rejects.toThrow('建链失败')

    const session = await runtime.ensure(connection(), ['a'])
    expect(session.isConnected()).toBe(true)
    expect(client.sessions).toHaveLength(2)
  })

  test('单地址读写复用采集会话，不因订阅集合不同而重建', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])

    const collected = await runtime.ensure(connection(), ['a', 'b'])
    const written = await runtime.ensure(connection(), ['c'])

    expect(written).toBe(collected)
    expect(client.sessions).toHaveLength(1)
    expect(client.sessions[0].subscriptions).toEqual([['a', 'b'], ['c']])
  })

  test('会话不支持回执时明确抛错，不退化成发布成功', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])

    await expect(
      runtime.writeAndWait(connection(), 'a', 1, { ackAddress: 'device/ack' }),
    ).rejects.toThrow(/不支持写入回执/)
  })
})
