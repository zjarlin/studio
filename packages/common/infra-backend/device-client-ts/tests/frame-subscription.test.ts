import { describe, expect, test } from 'bun:test'
import { DeviceClientRuntime } from '../backend/runtime.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceFrame,
  DeviceFrameSource,
  DeviceSession,
} from '../shared/contract.ts'

/**
 * `DeviceClientRuntime.subscribeFrames()` 的接线：能力判断、取消与断线区分。
 *
 * 取消函数与 `closed` 分开是必须的：把「我主动取消」当成「连接断了」，推送运行时
 * 会在每次改配置后立刻重连一次旧 broker，日志看起来像设备抖动。
 */

describe('Node 入口导出', () => {
  test('backend 入口与 shared 入口同样暴露帧能力守卫与类型', async () => {
    const backend = await import('../backend/index.ts')
    const shared = await import('../shared/index.ts')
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
  ): AsyncGenerator<DeviceFrame, void, unknown> {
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

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('等待条件超时')
}
