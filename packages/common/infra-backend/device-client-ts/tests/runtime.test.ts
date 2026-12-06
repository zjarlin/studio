import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../backend/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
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
  readonly eventSubscriptions: DeviceEventSubscription[] = []
  readonly eventCancels = { count: 0 }
  private eventListener: ((event: DeviceEvent) => void | Promise<void>) | undefined

  constructor(
    private readonly gate?: Deferred<void>,
    private readonly failConnect = false,
    private readonly events = false,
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

  async subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<() => Promise<void>> {
    if (!this.events) throw new Error('不支持')
    if (signal?.aborted === true) return async () => undefined
    this.eventSubscriptions.push(subscription)
    this.eventListener = onEvent
    let cancelled = false
    return async () => {
      if (cancelled) return
      cancelled = true
      this.eventCancels.count += 1
      this.eventListener = undefined
    }
  }

  emit(event: DeviceEvent): void {
    void this.eventListener?.(event)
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
    readonly supportsEvents = false,
  ) {}

  createSession(_connection: DeviceConnectionLike, _timeoutMs: number): DeviceSession {
    const session = new FakeSession(this.gate, this.failFirst && this.sessions.length === 0, this.supportsEvents)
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
    expect(client.sessions[0]?.subscriptions).toEqual([['a', 'b']])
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
    expect(client.sessions[0]?.closed).toBe(true)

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
    expect(client.sessions[0]?.subscriptions).toEqual([['a', 'b'], ['c']])
  })

  test('会话不支持回执时明确抛错，不退化成发布成功', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])

    await expect(
      runtime.writeAndWait(connection(), 'a', 1, { ackAddress: 'device/ack' }),
    ).rejects.toThrow(/不支持写入回执/)
  })
})

describe('DeviceClientRuntime 事件订阅', () => {
  test('事件订阅复用采集会话，回调到达时按原样交给调用方', async () => {
    const client = new FakeClient(undefined, false, true)
    const runtime = new DeviceClientRuntime([client])
    expect(runtime.supportsEvents(connection())).toBe(true)

    const seen: DeviceEvent[] = []
    const cancel = await runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: ['Message', 'Time'] },
      (event) => {
        seen.push(event)
      },
    )

    expect(client.sessions).toHaveLength(1)
    expect(client.sessions[0]?.eventSubscriptions).toEqual([
      { address: 'ns=2;s=Events', fields: ['Message', 'Time'] },
    ])
    const event = { data: { Message: '过载', Time: 1_900_000_000_000 }, sourceTimeMillis: 1_900_000_000_000 }
    client.sessions[0]?.emit(event)
    expect(seen).toEqual([event])

    await cancel()
    await cancel()
    expect(client.sessions[0]?.eventCancels.count).toBe(1)
  })

  test('客户端没声明事件能力时明确抛错，且不建链', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])

    expect(runtime.supportsEvents(connection())).toBe(false)
    await expect(
      runtime.subscribeEvents(connection(), { address: 'a', fields: [] }, () => undefined),
    ).rejects.toThrow(/不支持结构化事件订阅/)
    expect(client.sessions).toHaveLength(0)
  })

  test('建链期间被取消时不启动协议订阅，也不留下会话', async () => {
    const gate = deferred<void>()
    const client = new FakeClient(gate, false, true)
    const runtime = new DeviceClientRuntime([client])
    const controller = new AbortController()
    const subscribing = runtime.subscribeEvents(
      connection(),
      { address: 'a', fields: [] },
      () => undefined,
      controller.signal,
    )
    controller.abort()
    // `ensure()` 还没建完链就被取消：不能等它结束再返回。
    const cancel = await subscribing
    expect(client.sessions).toHaveLength(1)
    expect(client.sessions[0]?.eventSubscriptions).toHaveLength(0)
    await cancel()
  })

  test('关闭会话会清空连接探测结果，下一次 ensure 会重建', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])
    await runtime.ensure(connection(), ['a'])
    expect(runtime.isConnected(connection())).toBe(true)

    await runtime.close('c1')
    expect(runtime.isConnected(connection())).toBe(false)
    const next = await runtime.ensure(connection(), ['a'])
    expect(next).not.toBe(client.sessions[0])
  })

  test('会话自行报告远端失效后，isConnected=false 且下一次 ensure 重建', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])
    const first = await runtime.ensure(connection(), ['a'])
    expect(runtime.isConnected(connection())).toBe(true)

    // 模拟协议层收到 connection_lost / subscription terminated：本地句柄还在，
    // 但它已不能再接收数据，运行时必须依据 isConnected() 主动重建。
    ;(first as FakeSession).connected = false
    expect(runtime.isConnected(connection())).toBe(false)
    const second = await runtime.ensure(connection(), ['a'])

    expect(second).not.toBe(first)
    expect((first as FakeSession).closed).toBe(true)
    expect(client.sessions).toHaveLength(2)
  })
})

describe('DeviceClientRuntime 关闭时清理事件订阅', () => {
  test('close(id) 关闭会话，协议会话负责终止挂在它上面的监控项', async () => {
    const client = new FakeClient(undefined, false, true)
    const runtime = new DeviceClientRuntime([client])
    const cancel = await runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    )

    const session = client.sessions[0]
    expect(session?.closed).toBe(false)
    await runtime.close('c1')
    expect(session?.closed).toBe(true)
    // 显式取消仍可重复调用，且不因会话已经关闭而抛错。
    await cancel()
    await cancel()
    expect(session?.eventCancels.count).toBe(1)
  })
})
