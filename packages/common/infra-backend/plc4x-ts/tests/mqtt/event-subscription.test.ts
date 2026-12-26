import { describe, expect, test } from 'bun:test'
import type {
  DeviceEvent,
  DeviceEventSubscription,
  DeviceFrame,
  DeviceFrameSource,
} from '../../shared/device/index.ts'
import {
  DeviceEventConfigurationError,
  isDeviceEventConfigurationError,
} from '../../shared/device/contract.ts'
import type { DeviceFrameStream } from '../../shared/mqtt/message-inbox.ts'
import { subscribeMqttEvents, type MqttEventSubscriptionOptions } from '../../backend/mqtt/mqtt-event-subscription.ts'
import { MqttSession } from '../../backend/mqtt/mqtt-session.ts'
import type { BrokerSettings } from '../../shared/mqtt/broker-settings.ts'
import { stringifyJsonPreservingIntegers } from '../../shared/json-integers.ts'

/**
 * 事件订阅层：用可手动投喂的帧源覆盖空闲订阅、坏帧、取消与多消费者隔离。
 *
 * 这些路径不依赖真实 broker。真实 MQTT 连接只证明网络与认证，证明不了
 * 「取消后不再回调」「一个坏报文不会把整条事件流停掉」这类时序约束。
 */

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

function frame(topic: string, value: unknown, retained = false): DeviceFrame {
  return {
    channel: topic,
    payload: new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)),
    attributes: { retained: String(retained), receivedAt: String(Date.now()) },
  }
}

/**
 * 每次 `frames()` 调用对应一个独立队列；取消只结束自己的迭代器。
 *
 * `ready` 与真实 `MqttSession.frames()` 同形：建订成功后才 resolve。默认立即成功；
 * 失败用例通过构造参数让 `ready` 与首轮 `next()` 一起失败，覆盖「建订被 Broker
 * 拒绝时 subscribeEvents 必须拒绝，并且释放迭代器」的路径。
 */
class FakeFrameSource implements DeviceFrameSource {
  readonly requested: string[][] = []
  readonly loops: FrameLoop[] = []

  constructor(private readonly subscribeError?: Error) {}

  frames(topics: readonly string[], signal?: AbortSignal): DeviceFrameStream {
    this.requested.push([...topics])
    const loop = new FrameLoop(this, topics, signal)
    let readyResolve!: () => void
    let readyReject!: (error: unknown) => void
    const ready = new Promise<void>((resolve, reject) => {
      readyResolve = resolve
      readyReject = reject
    })
    const error = this.subscribeError
    if (error === undefined) {
      readyResolve()
    } else {
      loop.fail(error)
      readyReject(error)
    }
    return {
      ready,
      [Symbol.asyncIterator]: () => loop,
    }
  }

  nextLoop(): FrameLoop {
    const loop = this.loops.at(-1)
    if (loop === undefined) throw new Error('还没有帧消费者')
    return loop
  }
}

class FrameLoop implements AsyncIterator<DeviceFrame, void> {
  private readonly frames: DeviceFrame[] = []
  private waiting: Deferred<IteratorResult<DeviceFrame, void>> | undefined
  private failure: Error | undefined
  private done = false

  constructor(
    source: FakeFrameSource | undefined,
    readonly topics: readonly string[],
    private readonly signal: AbortSignal | undefined,
  ) {
    source?.loops.push(this)
    signal?.addEventListener('abort', () => this.finish(), { once: true })
  }

  push(frame: DeviceFrame): void {
    if (this.done || this.failure !== undefined) return
    const waiting = this.waiting
    if (waiting !== undefined) {
      this.waiting = undefined
      waiting.resolve({ value: frame, done: false })
      return
    }
    this.frames.push(frame)
  }

  fail(error: Error): void {
    if (this.done) return
    this.failure = error
    this.frames.length = 0
    const waiting = this.waiting
    this.waiting = undefined
    waiting?.reject(error)
  }

  async next(): Promise<IteratorResult<DeviceFrame, void>> {
    if (this.failure !== undefined) throw this.failure
    const frame = this.frames.shift()
    if (frame !== undefined) return { value: frame, done: false }
    if (this.done) return { value: undefined, done: true }
    const pending = deferred<IteratorResult<DeviceFrame, void>>()
    this.waiting = pending
    return await pending.promise
  }

  async return(): Promise<IteratorResult<DeviceFrame, void>> {
    this.finish()
    return { value: undefined, done: true }
  }

  private finish(): void {
    if (this.done) return
    this.done = true
    const waiting = this.waiting
    this.waiting = undefined
    waiting?.resolve({ value: undefined, done: true })
  }

  get finished(): boolean {
    return this.done
  }
}

/**
 * 只实现 `return()` 的帧源：不监听 `abort`，也不因信号自行结束。
 *
 * `DeviceFrameSource` 契约要求可迭代对象在 `return()` / `throw()` 时释放队列。
 * 取消路径若只依赖 abort，这类实现会永远留一个挂起的 `next()`。
 */
class ReturnOnlyFrameSource implements DeviceFrameSource {
  returnCalls = 0
  private pending: Deferred<IteratorResult<DeviceFrame, void>> | undefined

  constructor(private readonly ready: Promise<void> = Promise.resolve()) {}

  frames(): DeviceFrameStream {
    const source = this
    return {
      ready: this.ready,
      [Symbol.asyncIterator]: () => ({
        async next() {
          const pending = deferred<IteratorResult<DeviceFrame, void>>()
          source.pending = pending
          return await pending.promise
        },
        async return() {
          source.returnCalls += 1
          source.pending?.resolve({ value: undefined, done: true })
          source.pending = undefined
          return { value: undefined, done: true }
        },
      }),
    }
  }
}

async function waitFor(condition: () => boolean, message: string, timeoutMillis = 1_000): Promise<void> {
  const deadline = Date.now() + timeoutMillis
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${message}`)
    await Bun.sleep(2)
  }
}

/** 延迟建订成功的帧源：证明 `subscribeEvents()` 不会在 SUBSCRIBE 前提前返回。 */
class ManualReadyFrameSource implements DeviceFrameSource {
  private resolve!: () => void
  private readonly ready = new Promise<void>((resolve) => {
    this.resolve = resolve
  })

  frames(topics: readonly string[], signal?: AbortSignal): DeviceFrameStream {
    const loop = new FrameLoop(undefined, topics, signal)
    return {
      ready: this.ready,
      [Symbol.asyncIterator]: () => loop,
    }
  }

  resolveReady(): void {
    this.resolve()
  }
}

/**
 * 与真实 `MqttSession.frames()` 同序的帧源：`ready` 只在生成器第一次被 `next()`
 * 驱动、完成建订后才 resolve。若订阅端先等 `ready` 再拉 `next()`，两边会互相
 * 等待；这条夹具专门覆盖该顺序。
 */
class LazyReadyFrameSource implements DeviceFrameSource {
  private readyResolve!: () => void
  private readonly ready = new Promise<void>((resolve) => {
    this.readyResolve = resolve
  })
  readonly loops: FrameLoop[] = []
  started = false
  readySettled = false

  frames(topics: readonly string[], signal?: AbortSignal): DeviceFrameStream {
    const self = this
    const loop = new FrameLoop(undefined, topics, signal)
    this.loops.push(loop)
    return {
      ready: this.ready,
      async *[Symbol.asyncIterator](): AsyncGenerator<DeviceFrame, void, unknown> {
        self.started = true
        self.readyResolve()
        self.readySettled = true
        while (true) {
          const next = await loop.next()
          if (next.done === true) return
          yield next.value
        }
      },
    }
  }

  nextLoop(): FrameLoop {
    const loop = this.loops.at(-1)
    if (loop === undefined) throw new Error('还没有帧消费者')
    return loop
  }
}

/** 可在握手期投递帧的帧源：验证 `ready` 之前不会读帧。 */
class GatedFrameSource implements DeviceFrameSource {
  private resolve!: () => void
  private readonly ready = new Promise<void>((resolve) => {
    this.resolve = resolve
  })
  readonly loops: FrameLoop[] = []

  frames(topics: readonly string[], signal?: AbortSignal): DeviceFrameStream {
    const loop = new FrameLoop(undefined, topics, signal)
    this.loops.push(loop)
    return {
      ready: this.ready,
      [Symbol.asyncIterator]: () => loop,
    }
  }

  nextLoop(): FrameLoop {
    const loop = this.loops.at(-1)
    if (loop === undefined) throw new Error('还没有帧消费者')
    return loop
  }

  resolveReady(): void {
    this.resolve()
  }
}

describe('MQTT 结构化事件订阅', () => {
  test('非法主题与字段返回永久配置错误，不交给 worker 无限重试', async () => {
    const source = new FakeFrameSource()
    const error = await subscribeMqttEvents(
      source,
      { address: 'plant/#/alarm', fields: [] },
      () => undefined,
    ).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(DeviceEventConfigurationError)
    expect(isDeviceEventConfigurationError(error)).toBe(true)
    expect(source.requested).toEqual([])
  })

  test('事件类型筛选用在 MQTT 上时返回永久配置错误，不建立主题订阅', async () => {
    const source = new FakeFrameSource()
    const error = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [], eventTypes: ['alarm'] },
      () => undefined,
    ).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(DeviceEventConfigurationError)
    expect(String((error as Error).message)).toContain('不支持事件类型筛选')
    expect(source.requested).toEqual([])
  })

  test('空闲主题也能建订返回，之后到达的报文逐条回调', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/+/alarm', fields: ['code', 'severity'] },
      (event) => { events.push(event) },
    )

    expect(source.requested).toEqual([['plant/+/alarm']])
    const loop = source.nextLoop()
    loop.push(frame('plant/a/alarm', { code: 'E1', severity: 3, ignored: true }))
    await waitFor(() => events.length === 1, '首条事件')
    expect(events[0]).toEqual({ data: { code: 'E1', severity: 3 }, channel: 'plant/a/alarm' })
    await subscription.cancel()
    expect(loop.finished).toBe(true)
  })

  test('同一通配订阅保留每条报文实际命中的主题', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/+/alarm', fields: ['code'] },
      (event) => { events.push(event) },
    )

    const loop = source.nextLoop()
    loop.push(frame('plant/a/alarm', { code: 'A' }))
    loop.push(frame('plant/b/alarm', { code: 'B' }))
    await waitFor(() => events.length === 2, '两个主题的事件')
    expect(events).toEqual([
      { data: { code: 'A' }, channel: 'plant/a/alarm' },
      { data: { code: 'B' }, channel: 'plant/b/alarm' },
    ])
    await subscription.cancel()
  })

  test('空字段返回整条 JSON 对象', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, (event) => {
      events.push(event)
    })
    source.nextLoop().push(frame('plant/alarm', { code: 'E1', detail: { pressure: 3 } }))
    await waitFor(() => events.length === 1, '整条事件')
    expect(events[0]?.data).toEqual({ code: 'E1', detail: { pressure: 3 } })
    await subscription.cancel()
  })

  test('retained 帧跳过，不把旧保留消息当新事件', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const discarded: string[] = []
    const options: MqttEventSubscriptionOptions = { onDiscard: (reason) => { discarded.push(reason) } }
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      (event) => { events.push(event) },
      options,
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'OLD' }, true))
    loop.push(frame('plant/alarm', { code: 'NEW' }))
    await waitFor(() => events.length === 1, '新事件')
    expect(events[0]?.data).toEqual({ code: 'NEW' })
    expect(discarded.some((message) => message.includes('retained'))).toBe(true)
    await subscription.cancel()
  })

  test('订阅对象上的 onDiscard 在未传低层选项时也生效', async () => {
    const source = new FakeFrameSource()
    const discarded: string[] = []
    const subscription = await subscribeMqttEvents(
      source,
      {
        address: 'plant/alarm',
        fields: [],
        onDiscard: (reason) => { discarded.push(reason) },
      },
      () => undefined,
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', 'not json'))
    await waitFor(() => discarded.length === 1, '订阅级丢弃诊断')
    expect(discarded[0]).toContain('不是 JSON 对象')
    await subscription.cancel()
  })

  test('MqttSession 把事件订阅上的丢弃诊断交给报文解码层', async () => {
    const source = new FakeFrameSource()
    const settings: BrokerSettings = {
      broker: 'mqtt://127.0.0.1:1883',
      protocolVersion: 4,
      qos: 1,
      maxAgeMillis: 10_000,
      keepAliveSeconds: 10,
      connectTimeoutMs: 1_000,
      ackTimeoutMs: 5_000,
      clientId: 'session-discard-test',
    }
    const session = new MqttSession(settings)
    session.frames = (topics, signal) => source.frames(topics, signal)
    const discarded: string[] = []
    const handle = await session.subscribeEvents(
      {
        address: 'plant/alarm',
        fields: [],
        onDiscard: (reason) => { discarded.push(reason) },
      },
      () => undefined,
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'OLD' }, true))
    await waitFor(() => discarded.length === 1, '会话层丢弃诊断')
    expect(discarded[0]).toContain('retained')
    await handle.cancel()
  })

  test('非法 JSON / 非对象 / 空报文 / 非法 UTF-8 不断开订阅', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const discarded: string[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      (event) => { events.push(event) },
      { onDiscard: (reason) => { discarded.push(reason) } },
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', 'not json'))
    loop.push(frame('plant/alarm', '[1,2]'))
    loop.push({ channel: 'plant/alarm', payload: new Uint8Array(), attributes: { retained: 'false' } })
    loop.push({
      channel: 'plant/alarm',
      payload: new Uint8Array([
        ...new TextEncoder().encode('{"code":"'),
        0xff,
        ...new TextEncoder().encode('"}'),
      ]),
      attributes: { retained: 'false' },
    })
    loop.push(frame('plant/alarm', { code: 'GOOD' }))
    await waitFor(() => events.length === 1, '坏帧后的事件')
    expect(events[0]?.data).toEqual({ code: 'GOOD' })
    expect(discarded.length).toBe(4)
    await subscription.cancel()
  })

  test('事件回调抛错只记录，下一条继续回调', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const discarded: string[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      (event) => {
        events.push(event)
        if ((event.data as { code?: string }).code === 'BAD') throw new Error('落库失败')
      },
      { onDiscard: (reason) => { discarded.push(reason) } },
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'BAD' }))
    loop.push(frame('plant/alarm', { code: 'GOOD' }))
    await waitFor(() => events.length === 2, '两条回调')
    expect(events[1]?.data).toEqual({ code: 'GOOD' })
    expect(discarded.some((message) => message.includes('落库失败'))).toBe(true)
    await subscription.cancel()
  })

  test('取消幂等且返回后不再回调', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, (event) => {
      events.push(event)
    })
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'ONE' }))
    await waitFor(() => events.length === 1, '取消前事件')
    await subscription.cancel()
    await subscription.cancel()
    loop.push(frame('plant/alarm', { code: 'TWO' }))
    await Bun.sleep(10)
    expect(events.map((event) => (event.data as { code: string }).code)).toEqual(['ONE'])
    expect(loop.finished).toBe(true)
  })

  test('取消一条事件订阅不影响同会话另一个帧消费者', async () => {
    const source = new FakeFrameSource()
    const first: DeviceEvent[] = []
    const second: DeviceEvent[] = []
    const firstSubscription = await subscribeMqttEvents(source, { address: 'plant/a', fields: [] }, (event) => {
      first.push(event)
    })
    const secondSubscription = await subscribeMqttEvents(source, { address: 'plant/b', fields: [] }, (event) => {
      second.push(event)
    })
    expect(source.requested).toEqual([['plant/a'], ['plant/b']])
    const [firstLoop, secondLoop] = source.loops
    await firstSubscription.cancel()
    firstLoop!.push(frame('plant/a', { code: 'A' }))
    secondLoop!.push(frame('plant/b', { code: 'B' }))
    await waitFor(() => second.length === 1, '另一个消费者仍工作')
    expect(first).toHaveLength(0)
    expect(second[0]?.data).toEqual({ code: 'B' })
    await secondSubscription.cancel()
  })

  test('帧源建订失败会让 subscribeEvents 拒绝，并释放迭代器', async () => {
    const source = new FakeFrameSource(new Error('Broker 拒绝订阅主题'))
    await expect(
      subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, () => undefined),
    ).rejects.toThrow('Broker 拒绝订阅主题')
    expect(source.loops).toHaveLength(1)
    expect(source.loops[0]?.finished).toBe(true)
  })

  test('subscribeEvents 等到帧源 ready 后才返回', async () => {
    const source = new ManualReadyFrameSource()
    let settled = false
    const subscribing = subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, () => undefined)
      .then((handle) => {
        settled = true
        return handle
      })
    await Bun.sleep(10)
    expect(settled).toBe(false)
    source.resolveReady()
    const subscription = await subscribing
    expect(settled).toBe(true)
    await subscription.cancel()
  })

  test('真实帧源的 ready 依赖首次 next 时不会死锁', async () => {
    // `MqttSession.frames()` 的生成器只有在第一次 `next()` 时才执行建订并 resolve
    // `ready`。订阅端若先 `await ready` 再拉 `next()`，两边永远等不到对方。
    const source = new LazyReadyFrameSource()
    const events: DeviceEvent[] = []
    const subscribing = subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, (event) => {
      events.push(event)
    })
    const subscription = await Promise.race([
      subscribing,
      Bun.sleep(500).then(() => {
        throw new Error('事件订阅在建订阶段死锁')
      }),
    ])
    expect(source.started).toBe(true)
    expect(source.readySettled).toBe(true)
    source.nextLoop().push(frame('plant/alarm', { code: 'AFTER_READY' }))
    await waitFor(() => events.length === 1, '建订后首条事件')
    expect(events[0]?.data).toEqual({ code: 'AFTER_READY' })
    await subscription.cancel()
  })

  test('ready 之前到达的帧不会提前回调', async () => {
    // 帧源在握手期就投递一帧，然后再完成建订。事件订阅必须在 `ready` 之后才
    // 读帧；否则被 Broker 拒绝的建订会留下一条已写入库、随后才报失败的事件。
    const source = new GatedFrameSource()
    const events: DeviceEvent[] = []
    const subscribing = subscribeMqttEvents(source, { address: 'plant/alarm', fields: [] }, (event) => {
      events.push(event)
    })
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'EARLY' }))
    await Bun.sleep(10)
    expect(events).toHaveLength(0)
    source.resolveReady()
    const subscription = await subscribing
    await waitFor(() => events.length === 1, '握手成功后补交的早期帧')
    expect(events[0]?.data).toEqual({ code: 'EARLY' })
    loop.push(frame('plant/alarm', { code: 'LATE' }))
    await waitFor(() => events.length === 2, '握手后事件')
    expect(events[1]?.data).toEqual({ code: 'LATE' })
    await subscription.cancel()
  })

  test('握手挂起时取消也会关闭只依赖 return() 的迭代器', async () => {
    const ready = deferred<void>()
    const source = new ReturnOnlyFrameSource(ready.promise)
    const controller = new AbortController()
    const subscribing = subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      () => undefined,
      { signal: controller.signal },
    )
    await Bun.sleep(5)
    controller.abort()
    const subscription = await subscribing
    await subscription.cancel()
    expect(source.returnCalls).toBeGreaterThan(0)
  })

  test('外部信号在建订挂起时取消会立即结束，不等待 ready', async () => {
    // 真实 broker 不可达时 `ready` 可能一直不落定；调用方停机/重新配置时
    // 必须能取消一个尚未返回的订阅。
    const source = new ManualReadyFrameSource()
    const controller = new AbortController()
    const subscribing = subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      () => undefined,
      { signal: controller.signal },
    )
    await Bun.sleep(10)
    controller.abort()
    const subscription = await Promise.race([
      subscribing,
      Bun.sleep(500).then(() => {
        throw new Error('取消后仍在等待建订')
      }),
    ])
    await subscription.cancel()
  })

  test('外部信号取消后不再回调后续帧', async () => {
    const source = new FakeFrameSource()
    const controller = new AbortController()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      (event) => { events.push(event) },
      { signal: controller.signal },
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', { code: 'BEFORE' }))
    await waitFor(() => events.length === 1, '取消前事件')
    controller.abort()
    await subscription.cancel()
    loop.push(frame('plant/alarm', { code: 'AFTER' }))
    await Bun.sleep(10)
    expect(events.map((event) => (event.data as { code: string }).code)).toEqual(['BEFORE'])
    expect(loop.finished).toBe(true)
  })

  test('取消时释放只依赖 return() 的帧迭代器', async () => {
    const source = new ReturnOnlyFrameSource()
    const controller = new AbortController()
    const subscribing = subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      () => undefined,
      { signal: controller.signal },
    )
    const subscription = await subscribing
    controller.abort()
    await subscription.cancel()
    expect(source.returnCalls).toBeGreaterThan(0)
  })

  test('诊断回调抛错不会中断后续事件', async () => {
    const source = new FakeFrameSource()
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: [] },
      (event) => { events.push(event) },
      {
        onDiscard: () => {
          throw new Error('诊断写入失败')
        },
      },
    )
    const loop = source.nextLoop()
    loop.push(frame('plant/alarm', 'not json'))
    loop.push(frame('plant/alarm', { code: 'GOOD' }))
    await waitFor(() => events.length === 1, '诊断失败后的合法事件')
    expect(events[0]?.data).toEqual({ code: 'GOOD' })
    await subscription.cancel()
  })

  test('字段投影仍保留 19 位整数原文，可直接按原文字面量落库', async () => {
    const source = new FakeFrameSource()
    const big = '2080523674778288136'
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(source, { address: 'plant/alarm', fields: ['id'] }, (event) => {
      events.push(event)
    })
    // 用原文 token 构造报文：`JSON.stringify` 会把 Number 舍入值写成附近另一个数。
    source.nextLoop().push({
      channel: 'plant/alarm',
      payload: new TextEncoder().encode(`{"id":${big},"other":1}`),
      attributes: { retained: 'false', receivedAt: String(Date.now()) },
    })
    await waitFor(() => events.length === 1, '投影事件')
    const data = events[0]?.data as Record<string, unknown>
    expect(Object.hasOwn(data, 'other')).toBe(false)
    expect(stringifyJsonPreservingIntegers(data)).toBe(`{"id":${big}}`)
    await subscription.cancel()
  })

  test('嵌套路径投影与数组内整数原文经订阅链路保真', async () => {
    const source = new FakeFrameSource()
    const big = '2080523674778288136'
    const events: DeviceEvent[] = []
    const subscription = await subscribeMqttEvents(
      source,
      { address: 'plant/alarm', fields: ['/detail/pressure', '/detail/id', '/items/0/id'] },
      (event) => { events.push(event) },
    )
    // 报文刻意保留 19 位整数的原文 token，并让未被选择的字段留在原处。
    source.nextLoop().push({
      channel: 'plant/alarm',
      payload: new TextEncoder().encode(
        `{"detail":{"pressure":3,"id":${big},"other":"x"},"items":[{"id":${big}}],"ignored":1}`,
      ),
      attributes: { retained: 'false', receivedAt: String(Date.now()) },
    })
    await waitFor(() => events.length === 1, '嵌套投影事件')
    const data = events[0]?.data as Record<string, unknown>
    expect(Object.hasOwn(data, 'ignored')).toBe(false)
    expect(stringifyJsonPreservingIntegers(data)).toBe(
      `{"detail":{"pressure":3,"id":${big}},"items":[{"id":${big}}]}`,
    )
    await subscription.cancel()
  })
})
