import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../backend/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
  DeviceEventSubscriptionHandle,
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
  /** 协议关闭的闸门；给了就表示 `close()` 不会立刻落定。 */
  closeGate: Deferred<void> | undefined
  readonly subscriptions: string[][] = []
  readonly eventSubscriptions: DeviceEventSubscription[] = []
  readonly eventCancels = { count: 0 }
  readonly eventEntry = deferred<void>()
  /** 让用例手动终结某次事件订阅，模拟项被服务端删除。 */
  readonly eventSubscriptionsClosed: Array<() => void> = []
  private eventListener: ((event: DeviceEvent) => void | Promise<void>) | undefined

  constructor(
    private readonly gate?: Deferred<void>,
    private readonly failConnect = false,
    private readonly events = false,
    /** 订阅阶段忽略外部 signal：模拟真实 OPC UA 只在拿到句柄后取消。 */
    private readonly ignoreEventSignal = false,
    /** 建订闸门；给了就表示建链成功后订阅仍会挂起一段。 */
    private readonly eventGate?: Deferred<void>,
  ) {}

  async connect(): Promise<void> {
    if (this.gate !== undefined) await this.gate.promise
    if (this.failConnect) throw new Error('建链失败')
    this.connected = true
  }

  /** 订阅闸门；给了就表示点订阅会挂起一段，用来复现关闭落在订阅等待期。 */
  subscribeGate: Deferred<void> | undefined

  async subscribe(addresses: readonly string[]): Promise<void> {
    if (this.subscribeGate !== undefined) await this.subscribeGate.promise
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
  ): Promise<DeviceEventSubscriptionHandle> {
    if (!this.events) throw new Error('不支持')
    this.eventEntry.resolve()
    if (!this.ignoreEventSignal && signal?.aborted === true) {
      return { cancel: async () => undefined, closed: Promise.resolve() }
    }
    if (this.eventGate !== undefined) await this.eventGate.promise
    this.eventSubscriptions.push(subscription)
    this.eventListener = onEvent
    let cancelled = false
    let finish!: () => void
    const closed = new Promise<void>((resolve) => {
      finish = resolve
    })
    this.eventSubscriptionsClosed.push(finish)
    return {
      cancel: async () => {
        if (cancelled) return
        cancelled = true
        finish()
        this.eventCancels.count += 1
        this.eventListener = undefined
      },
      closed,
    }
  }

  emit(event: DeviceEvent): void {
    void this.eventListener?.(event)
  }

  async close(): Promise<void> {
    this.closed = true
    if (this.closeGate !== undefined) await this.closeGate.promise
  }
}

class FakeClient implements DeviceClient {
  readonly driverIds = ['fake']
  readonly sessions: FakeSession[] = []

  constructor(
    private readonly gate?: Deferred<void>,
    private readonly failFirst = false,
    readonly supportsEvents = false,
    private readonly ignoreEventSignal = false,
    private readonly eventGate?: Deferred<void>,
  ) {}

  createSession(_connection: DeviceConnectionLike, _timeoutMs: number): DeviceSession {
    const session = new FakeSession(
      this.gate,
      this.failFirst && this.sessions.length === 0,
      this.supportsEvents,
      this.ignoreEventSignal,
      this.eventGate,
    )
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

  test('close 主动中止在途建链：不挂到连接超时，也不留下已关闭的会话', async () => {
    const gate = deferred<void>()
    const client = new FakeClient(gate)
    const runtime = new DeviceClientRuntime([client])

    const pending = runtime.ensure(connection(), ['a'])
    // 建链一直挂着（真实场景是 DNS 或半开 TCP）；close 必须立刻放行它，
    // 而不是等协议的 connectTimeout。
    const closing = runtime.close('c1')
    expect(await Promise.race([
      closing.then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])).toBe('done')
    // 在途会话已经被主动关闭：协议侧会据此结束 connect。
    expect(client.sessions[0]?.closed).toBe(true)
    expect(runtime.isConnected(connection())).toBe(false)

    gate.resolve()
    await expect(pending).rejects.toThrow(/已关闭/)
    expect(runtime.isConnected(connection())).toBe(false)

    const next = await runtime.ensure(connection(), ['a'])
    expect(next).not.toBe(client.sessions[0])
    await runtime.dispose()
  })

  test('close 后旧的永不落定建链不再挡住同 id 的下一次 ensure', async () => {
    // 旧实现只关会话、不摘 `pending`。真实网络里 `connect()` 可能永远不落定，
    // 于是下一次 ensure 仍去 `await` 旧 promise，采集任务重建与 `dispose()`
    // 再次挂住。关会话只是让这次连接尽快结束，摘表项才是让运行时能往前走。
    const stalled = deferred<void>()
    const client = new FakeClient(stalled)
    const runtime = new DeviceClientRuntime([client])

    const first = runtime.ensure(connection(), ['a'])
    expect(client.sessions).toHaveLength(1)
    await runtime.close('c1')
    // 第一次建链仍在等协议闸门，但运行时不能再把新调用排在它后面。
    const second = runtime.ensure(connection(), ['a'])
    expect(client.sessions).toHaveLength(2)

    // 放行旧建链：它必须按代际作废，不能覆盖新会话。
    stalled.resolve()
    await expect(first).rejects.toThrow(/已关闭/)
    const session = await second
    expect(session).toBe(client.sessions[1] as FakeSession)
    expect(client.sessions[0]?.closed).toBe(true)
    expect(client.sessions[1]?.closed).toBe(false)
    await runtime.dispose()
  })

  test('协议关闭挂起时 close 仍然立即返回，不把停机挂在关闭钩子上', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])
    const session = await runtime.ensure(connection(), ['a'])
    // 真实 MQTT 的 `client.end()` 回调、OPC UA 关闭 secure channel 都可能不落定。
    ;(session as FakeSession).closeGate = deferred<void>()
    const closing = runtime.close('c1')
    expect(await Promise.race([
      closing.then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])).toBe('done')
    // 会话已经从运行时摘除，后续读写不会复用它。
    expect(runtime.isConnected(connection())).toBe(false)
    ;(session as FakeSession).closeGate?.resolve()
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
    const handle = await runtime.subscribeEvents(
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

    await handle.cancel()
    await handle.cancel()
    expect(client.sessions[0]?.eventCancels.count).toBe(1)
  })

  test('事件订阅对象上的丢弃诊断原样交给协议会话', async () => {
    const client = new FakeClient(undefined, false, true)
    const runtime = new DeviceClientRuntime([client])
    const discarded: string[] = []
    const onDiscard = (reason: string): void => { discarded.push(reason) }

    const handle = await runtime.subscribeEvents(
      connection(),
      { address: 'plant/alarm', fields: [], onDiscard },
      () => undefined,
    )

    const received = client.sessions[0]?.eventSubscriptions[0]
    expect(received?.onDiscard).toBe(onDiscard)
    received?.onDiscard?.('坏帧')
    expect(discarded).toEqual(['坏帧'])
    await handle.cancel()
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
    const handle = await subscribing
    expect(client.sessions).toHaveLength(1)
    expect(client.sessions[0]?.eventSubscriptions).toHaveLength(0)
    await handle.cancel()
  })

  test('建链阶段被取消不关闭同连接上点位采集正在使用的会话', async () => {
    const gate = deferred<void>()
    // 真实 OPC UA 的 `subscribeEvents()` 不把 signal 交给监控项创建，取消只在
    // 拿到句柄后生效；这一条正好覆盖「建链刚 success、协议层还在建订」的窗口。
    const client = new FakeClient(gate, false, true, true)
    const runtime = new DeviceClientRuntime([client])

    // 采集任务先发起建链；推送/事件任务随后在同一连接上建订，并被取消。
    const collecting = runtime.ensure(connection(), ['a'])
    const controller = new AbortController()
    const subscribing = runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
      controller.signal,
    )
    controller.abort()
    const handle = await subscribing
    await handle.cancel()

    gate.resolve()
    const shared = await collecting
    // 取消事件订阅只放弃本次建订，不应把采集正在用的连接掐掉。
    expect(runtime.isConnected(connection())).toBe(true)
    expect(shared.isConnected()).toBe(true)
    expect(shared).toBe(client.sessions[0])
    await runtime.dispose()
  })

  test('建链成功但建订挂起时取消：迟到的协议订阅被终止，会话留给采集', async () => {
    const eventGate = deferred<void>()
    // 真实 OPC UA：`connect()` 已成功，`CreateMonitoredItems` 仍在服务端排队。
    const client = new FakeClient(undefined, false, true, true, eventGate)
    const runtime = new DeviceClientRuntime([client])
    const collecting = runtime.ensure(connection(), ['a'])
    await collecting
    const controller = new AbortController()
    const subscribing = runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
      controller.signal,
    )

    // 确定性等到运行时真正进入协议层建订，再取消；否则用例可能测成「建订前取消」。
    await client.sessions[0]?.eventEntry.promise
    controller.abort()
    // 建订挂起期间取消：调用方立即拿到句柄，不等待服务端。
    const handle = await Promise.race([
      subscribing,
      Bun.sleep(500).then(() => { throw new Error('建订阶段取消没有立刻返回') }),
    ])
    expect(client.sessions[0]?.eventCancels.count).toBe(0)

    // 句柄的取消与关闭都要覆盖迟到订阅的协议清理，不能先报告已经清理完成。
    let cancelSettled = false
    const cancelling = handle.cancel().then(() => { cancelSettled = true })
    let closed = false
    void handle.closed.then(() => { closed = true })
    await Bun.sleep(10)
    expect(cancelSettled).toBe(false)
    expect(closed).toBe(false)

    eventGate.resolve()
    await cancelling
    await handle.closed
    // 迟到的监控项必须被终止，不能取消之后还留着一条不会被消费的订阅。
    expect(client.sessions[0]?.eventCancels.count).toBe(1)
    // 同一个会话仍在服务采集：取消事件订阅不该关掉共享连接。
    expect(runtime.isConnected(connection())).toBe(true)
    await runtime.dispose()
  })

  test('建订永不返回时，取消在兜底超时后落定，不永久等待协议', async () => {
    const eventGate = deferred<void>()
    const client = new FakeClient(undefined, false, true, true, eventGate)
    // 20ms 只用于测试；真实驱动会按默认 1 秒兜底。业务侧仍可等待 `closed`
    // 看到正常的有限清算，而不是一个永远不会 resolve 的 Promise。
    const runtime = new DeviceClientRuntime([client], 20)
    const controller = new AbortController()
    const subscribing = runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
      controller.signal,
    )
    await client.sessions[0]?.eventEntry.promise
    controller.abort()
    const handle = await subscribing
    const startedAt = Date.now()
    await handle.cancel()
    await handle.closed
    expect(Date.now() - startedAt).toBeLessThan(500)
    // 迟到的建订仍未完成；它一旦完成，后台清理路径仍会执行协议取消。
    eventGate.resolve()
    await Bun.sleep(10)
    expect(client.sessions[0]?.eventCancels.count).toBe(1)
    await runtime.dispose()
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

  test('订阅等待期间 close：ensure 不返回已关闭会话', async () => {
    const client = new FakeClient()
    const runtime = new DeviceClientRuntime([client])
    const session = await runtime.ensure(connection(), ['a'])
    // 新增地址会进入 subscribe()；真实协议这里要等服务端确认监控项。
    const gate = deferred<void>()
    ;(session as FakeSession).subscribeGate = gate
    const reading = runtime.ensure(connection(), ['b'])
    // 等 ensure 真正进入 subscribe() 的等待，再关闭；否则用例测成「关闭后全新 ensure」。
    await Bun.sleep(0)
    await runtime.close('c1')
    gate.resolve()

    await expect(reading).rejects.toThrow(/订阅过程中已关闭/)
    expect(runtime.isConnected(connection())).toBe(false)
    await runtime.dispose()
  })

  test('首次建链完成后的订阅等待期间 close：同样不返回已关闭会话', async () => {
    // 用建链闸门把 connect 挂住，等会话对象出现后先装订阅闸门，再放行建链。
    const connectGate = deferred<void>()
    const client = new FakeClient(connectGate)
    const runtime = new DeviceClientRuntime([client])
    const creating = runtime.ensure(connection(), ['a'])
    await Bun.sleep(0)
    const subscribeGate = deferred<void>()
    ;(client.sessions[0] as FakeSession).subscribeGate = subscribeGate
    connectGate.resolve()
    await Bun.sleep(0)
    await runtime.close('c1')
    subscribeGate.resolve()

    await expect(creating).rejects.toThrow(/订阅过程中已关闭/)
    expect(runtime.isConnected(connection())).toBe(false)
    await runtime.dispose()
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
    const handle = await runtime.subscribeEvents(
      connection(),
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    )

    const session = client.sessions[0]
    expect(session?.closed).toBe(false)
    await runtime.close('c1')
    expect(session?.closed).toBe(true)
    // 显式取消仍可重复调用，且不因会话已经关闭而抛错。
    await handle.cancel()
    await handle.cancel()
    expect(session?.eventCancels.count).toBe(1)
  })
})
