import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../../backend/device/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceFrame,
  DeviceFrameSource,
  DeviceSession,
} from '../../shared/device/contract.ts'

/**
 * `DeviceClientRuntime.subscribeFrames()` 的接线：能力判断、取消与断线区分。
 *
 * 取消函数与 `closed` 分开是必须的：把「我主动取消」当成「连接断了」，推送运行时
 * 会在每次改配置后立刻重连一次旧 broker，日志看起来像设备抖动。
 */

describe('Node 入口导出', () => {
  test('backend 入口与 shared 入口同样暴露帧能力守卫与类型', async () => {
    const backend = await import('../../backend/device/index.ts')
    const shared = await import('../../shared/device/index.ts')
    // 协议包与运行时都从 `backend` 入口取守卫；只导出事件能力会让调用方误以为
    // 帧能力不存在，或在类型层被迫深入 `shared/contract.ts`。
    expect(backend.supportsFrames).toBe(shared.supportsFrames)
    expect(typeof backend.supportsFrames).toBe('function')
  })
})

const CONNECTION: DeviceConnectionLike = {
  id: 'c1',
  name: 'c1',
  driverId: 'fake',
  protocolCode: 'fake',
  connectionString: 'fake://host',
  timeoutMillis: 1_000,
}

class FakeSession implements DeviceSession, DeviceFrameSource {
  readonly received: string[] = []
  private readonly buffered: DeviceFrame[] = []
  private wake: (() => void) | undefined
  private ended = false
  private failure: Error | undefined
  closed = false

  connect(): Promise<void> {
    return Promise.resolve()
  }
  subscribe(_addresses: readonly string[]): Promise<void> {
    return Promise.resolve()
  }
  read(): Promise<never> {
    throw new Error('not used')
  }
  write(): Promise<void> {
    return Promise.resolve()
  }
  isConnected(): boolean {
    return !this.closed
  }
  async close(): Promise<void> {
    this.closed = true
    this.drop(new Error('MQTT 连接已断开'))
  }

  async *frames(
    _topics: readonly string[],
    signal?: AbortSignal,
  ): AsyncIterable<DeviceFrame> {
    const onAbort = (): void => {
      this.ended = true
      this.notify()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      while (true) {
        if (this.failure !== undefined) throw this.failure
        const next = this.buffered.shift()
        if (next !== undefined) {
          this.received.push(next.channel)
          yield next
          continue
        }
        if (this.ended) return
        await new Promise<void>((resolve) => { this.wake = resolve })
        this.wake = undefined
      }
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  push(channel: string, payload = ''): void {
    this.buffered.push({
      channel,
      payload: new TextEncoder().encode(payload),
      attributes: { retained: 'false' },
    })
    this.notify()
  }

  drop(error: Error): void {
    this.failure = error
    this.ended = true
    this.notify()
  }

  private notify(): void {
    const wake = this.wake
    this.wake = undefined
    wake?.()
  }
}

/**
 * 一帧已经准备好但尚未交回泵循环的帧源。
 *
 * 外部取消与帧落定同一轮微任务里发生时，取消方必须先让泵看到停止位，否则
 * Promise.race 已选中的帧仍会被交付。
 */
class GatedSingleFrameSession extends FakeSession {
  private releaseGate!: () => void
  private readonly gate = new Promise<void>((resolve) => { this.releaseGate = resolve })
  private enteredResolve!: () => void
  readonly entered = new Promise<void>((resolve) => { this.enteredResolve = resolve })

  release(): void {
    this.releaseGate()
  }

  override frames(_topics: readonly string[], _signal?: AbortSignal): AsyncIterable<DeviceFrame> {
    let handedOut = false
    return {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<DeviceFrame, void>> => {
          this.enteredResolve()
          await this.gate
          if (handedOut) {
            await new Promise<void>(() => undefined)
          }
          handedOut = true
          return {
            done: false,
            value: { channel: 'a/race', payload: new Uint8Array(), attributes: {} },
          }
        },
        return: async (): Promise<IteratorResult<DeviceFrame, void>> => ({ done: true, value: undefined }),
      }),
    }
  }
}

function client(session: FakeSession, supportsFrames = true): DeviceClient {
  return {
    driverIds: ['fake'],
    supportsFrames,
    createSession: () => session,
  }
}

describe('DeviceClientRuntime.subscribeFrames', () => {
  test('未声明能力的客户端在 ensure 前就明确拒绝', async () => {
    const runtime = new DeviceClientRuntime([client(new FakeSession(), false)])
    expect(runtime.supportsFrames(CONNECTION)).toBe(false)
    await expect(runtime.subscribeFrames(CONNECTION, ['a/#'], () => undefined))
      .rejects.toThrow('不支持原始帧订阅')
    await runtime.dispose()
  })

  test('帧按到达顺序交给回调；取消后 closed 是正常结束', async () => {
    const session = new FakeSession()
    const runtime = new DeviceClientRuntime([client(session)])
    const frames: string[] = []
    const subscription = await runtime.subscribeFrames(CONNECTION, ['a/#'], (frame) => {
      frames.push(frame.channel)
    })
    session.push('a/1', 'one')
    session.push('a/2', 'two')
    await waitFor(() => frames.length === 2)
    expect(frames).toEqual(['a/1', 'a/2'])
    await subscription.cancel()
    expect(await subscription.closed).toEqual({ failed: false })
    expect(session.closed).toBe(false)
    await runtime.dispose()
  })

  test('协议侧断线以 failed=true 交给调用方重建', async () => {
    const session = new FakeSession()
    const runtime = new DeviceClientRuntime([client(session)])
    const subscription = await runtime.subscribeFrames(CONNECTION, ['a/#'], () => undefined)
    session.drop(new Error('MQTT 连接已断开'))
    const outcome = await subscription.closed
    expect(outcome.failed).toBe(true)
    if (outcome.failed) expect((outcome.error as Error).message).toBe('MQTT 连接已断开')
    await runtime.dispose()
  })

  test('单帧回调抛错会结束消费并带出异常', async () => {
    const session = new FakeSession()
    const runtime = new DeviceClientRuntime([client(session)])
    const subscription = await runtime.subscribeFrames(CONNECTION, ['a/#'], () => {
      throw new Error('写库失败')
    })
    session.push('a/1')
    const outcome = await subscription.closed
    expect(outcome.failed).toBe(true)
    if (outcome.failed) expect((outcome.error as Error).message).toBe('写库失败')
    await runtime.dispose()
  })

  test('帧已落定但尚未交付时外部取消，不再调用回调', async () => {
    const session = new GatedSingleFrameSession()
    const runtime = new DeviceClientRuntime([client(session)])
    const controller = new AbortController()
    const frames: string[] = []
    const subscription = await runtime.subscribeFrames(
      CONNECTION,
      ['a/#'],
      (frame) => { frames.push(frame.channel) },
      controller.signal,
    )
    await session.entered
    session.release()
    controller.abort()
    expect(await subscription.closed).toEqual({ failed: false })
    expect(frames).toEqual([])
    await runtime.dispose()
  })

  test('外部 AbortSignal 取消等价于 cancel()', async () => {
    const session = new FakeSession()
    const runtime = new DeviceClientRuntime([client(session)])
    const controller = new AbortController()
    const subscription = await runtime.subscribeFrames(CONNECTION, ['a/#'], () => undefined, controller.signal)
    controller.abort()
    expect(await subscription.closed).toEqual({ failed: false })
    await runtime.dispose()
  })
})

async function waitFor(predicate: () => boolean, message = '等待条件超时'): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(message)
}

/**
 * 建链阶段取消的回归夹具：`connect()` 挂起，直到用例显式放行。
 *
 * 真实的 MQTT `connect()` 会等 TCP/TLS/SUBACK，最长 15 秒；如果取消只能等到
 * 它自己结束，改配置或停推送时就会出现「已经点了停止，任务还在等旧 broker」。
 */
class GatedSession extends FakeSession {
  framesCalls = 0

  constructor(private readonly gate: Promise<void>) {
    super()
  }

  override async connect(): Promise<void> {
    await this.gate
  }

  override async *frames(
    topics: readonly string[],
    signal?: AbortSignal,
  ): AsyncGenerator<DeviceFrame, void, unknown> {
    this.framesCalls += 1
    yield* super.frames(topics, signal)
  }
}

/** 让「本应立刻返回」的路径在一个确定的上限内失败，而不是挂住整个测试进程。 */
function timeoutAfter(millis: number, message: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(message)), millis)
  })
}

describe('DeviceClientRuntime.subscribeFrames 建订阶段取消', () => {
  test('帧源建订挂起时 cancel 有界返回，迟到帧不再交给回调', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const session = new GatedFramesSession(gate)
    const runtime = new DeviceClientRuntime([client(session as unknown as FakeSession)], 20)
    const frames: string[] = []
    const subscription = await runtime.subscribeFrames(CONNECTION, ['a/#'], (frame) => {
      frames.push(frame.channel)
    })
    await waitFor(() => session.entered, '帧源进入建订')

    const startedAt = Date.now()
    await subscription.cancel()
    expect(Date.now() - startedAt).toBeLessThan(500)
    release()
    session.push('a/late')
    await Bun.sleep(20)
    expect(frames).toEqual([])
    await runtime.dispose()
  })
})

describe('DeviceClientRuntime 停机边界', () => {
  test('协议会话关闭永不落定时 dispose 有界返回', async () => {
    const session = new FakeSession()
    const runtime = new DeviceClientRuntime([
      client(session as unknown as FakeSession),
    ], 20)
    const subscribed = await runtime.subscribeFrames(CONNECTION, ['a/#'], () => undefined)
    await subscribed.cancel()
    ;(session as unknown as { close: () => Promise<void> }).close = () => new Promise(() => undefined)

    const outcome = await Promise.race([
      runtime.dispose().then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])
    expect(outcome).toBe('done')
  })
})

describe('DeviceClientRuntime.subscribeFrames 建链阶段取消', () => {
  test('信号已经取消时直接返回，不建链也不启动帧消费', async () => {
    const sessions: FakeSession[] = []
    const runtime = new DeviceClientRuntime([{
      driverIds: ['fake'],
      supportsFrames: true,
      createSession: () => {
        const session = new FakeSession()
        sessions.push(session)
        return session
      },
    }])
    const controller = new AbortController()
    controller.abort()

    const subscription = await runtime.subscribeFrames(
      CONNECTION,
      ['a/#'],
      () => undefined,
      controller.signal,
    )

    expect(sessions).toHaveLength(0)
    expect(await subscription.closed).toEqual({ failed: false })
    await subscription.cancel()
    await runtime.dispose()
  })

  test('建链挂起时取消会立刻返回，且放行后也不会启动帧消费', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const session = new GatedSession(gate)
    const runtime = new DeviceClientRuntime([client(session)])
    const controller = new AbortController()

    const subscribing = runtime.subscribeFrames(
      CONNECTION,
      ['a/#'],
      () => undefined,
      controller.signal,
    )
    controller.abort()

    // 修复前这里会一直等 `connect()`；真实场景是等满 15 秒连接超时。
    const subscription = await Promise.race([
      subscribing,
      timeoutAfter(500, '建链阶段取消没有立刻返回'),
    ])
    expect(session.framesCalls).toBe(0)
    expect(await subscription.closed).toEqual({ failed: false })

    // 放行旧建链：迟到的会话不能反过来启动消费。
    release()
    await Bun.sleep(10)
    expect(session.framesCalls).toBe(0)
    // 取消只放弃本次帧消费，不替调用方关闭可能已被同连接其它任务复用的会话。
    expect(session.closed).toBe(false)
    await runtime.dispose()
  })

  test('建链阶段取消不关闭同连接上点位采集正在使用的会话', async () => {
    const gate = deferred<void>()
    const client = new GatedClient(gate.promise)
    const runtime = new DeviceClientRuntime([client])

    // 采集任务先发起建链（与推送接入共用同一个连接 id）。
    const collecting = runtime.ensure(CONNECTION, ['a'])
    // 推送接入随后在同一连接上订阅帧，随后被取消。
    const controller = new AbortController()
    const subscribing = runtime.subscribeFrames(CONNECTION, ['a/#'], () => undefined, controller.signal)
    controller.abort()
    const subscription = await subscribing
    expect(await subscription.closed).toEqual({ failed: false })

    gate.resolve()
    const session = await collecting
    // 采集拿到的是仍然可用的会话：帧订阅取消没有把别人正在用的连接掐掉。
    expect(runtime.isConnected(CONNECTION)).toBe(true)
    expect(session.isConnected()).toBe(true)
    expect(session).toBe(client.sessions[0]!)
    await runtime.dispose()
  })
})

/** 帧源建订闸门：`ready` 与首个 `next()` 都卡在 SUBACK 等价物上。 */
class GatedFramesSession extends FakeSession {
  entered = false

  constructor(private readonly subscribeGate: Promise<void>) {
    super()
  }

  override frames(
    topics: readonly string[],
    signal?: AbortSignal,
  ): AsyncGenerator<DeviceFrame, void, unknown> {
    const source = super.frames(topics, signal)
    const gate = this.subscribeGate
    this.entered = true
    return (async function* () {
      await gate
      yield* source
    })()
  }
}

/** 可控制的建链闸门：与 `runtime.test.ts` 的 `Deferred` 同一用途。 */
function deferred<T>(): { readonly promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

class GatedClient implements DeviceClient {
  readonly driverIds = ['fake']
  readonly supportsFrames = true
  readonly sessions: FakeSession[] = []

  constructor(private readonly gate: Promise<void>) {}

  createSession(): DeviceSession {
    const session = new GatedSession(this.gate)
    this.sessions.push(session)
    return session
  }
}
