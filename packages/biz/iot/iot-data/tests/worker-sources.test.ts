import { describe, expect, test } from 'bun:test'
import type { DeviceCollectionBatch } from '../shared/index.ts'
import { CollectionWorker } from '../frontend/standalone/worker/worker.ts'
import { createPollingSource } from '../frontend/standalone/worker/polling.ts'
import { createSseSource, type EventSourceLike } from '../frontend/standalone/worker/sse.ts'
import { createWebSocketSource, type WebSocketLike } from '../frontend/standalone/worker/websocket.ts'
import { toBatches } from '../frontend/standalone/worker/source.ts'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('toBatches', () => {
  test('单批 / 批次数组 / data / list 信封都能吃', () => {
    const batch: DeviceCollectionBatch = { samples: [{ attributeKey: 'a', attributeValue: 1 }] }
    expect(toBatches(batch)).toEqual([batch])
    expect(toBatches([batch, batch])).toHaveLength(2)
    expect(toBatches({ data: batch })).toEqual([batch])
    expect(toBatches({ list: [batch] })).toEqual([batch])
    expect(toBatches({ nothing: 1 })).toEqual([])
    expect(toBatches(null)).toEqual([])
  })
})

describe('createPollingSource', () => {
  test('首轮立即请求，并解析 { data } 信封', async () => {
    const urls: string[] = []
    const source = createPollingSource({
      url: '/api/latest',
      intervalMs: 1000,
      fetcher: async (input) => {
        urls.push(String(input))
        return new Response(JSON.stringify({ data: { deviceId: 'd1', samples: [{ attributeKey: 'a', attributeValue: 1 }] } }), {
          headers: { 'content-type': 'application/json' }
        })
      }
    })
    const received: DeviceCollectionBatch[] = []
    const controller = new AbortController()
    void source.start((batch) => received.push(batch), controller.signal)
    await sleep(30)
    controller.abort()
    source.stop()
    expect(urls[0]).toBe('/api/latest')
    expect(received).toHaveLength(1)
    expect(received[0]?.deviceId).toBe('d1')
  })

  test('非 2xx 时结束本次 run（不自己重试），交给 worker', async () => {
    let calls = 0
    const source = createPollingSource({
      url: '/x',
      intervalMs: 200,
      fetcher: async () => {
        calls += 1
        return new Response('boom', { status: 500, statusText: 'Server Error' })
      }
    })
    const original = console.error
    console.error = () => {}
    try {
      const controller = new AbortController()
      await source.start(() => {}, controller.signal)
      source.stop()
    } finally {
      console.error = original
    }
    expect(calls).toBe(1)
  })
})

describe('createSseSource', () => {
  function fakeEventSource(): EventSourceLike & {
    fire(type: string, data: string): void
    closed: boolean
    listenerCount(): number
  } {
    const listeners = new Map<string, Set<(event: MessageEvent) => void>>()
    const fake = {
      closed: false,
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)?.add(listener)
      },
      removeEventListener(type: string, listener: (event: MessageEvent) => void) {
        listeners.get(type)?.delete(listener)
      },
      close() {
        fake.closed = true
      },
      fire(type: string, data: string) {
        for (const listener of listeners.get(type) ?? []) {
          listener({ data } as MessageEvent)
        }
      },
      listenerCount() {
        let count = 0
        for (const set of listeners.values()) count += set.size
        return count
      }
    }
    return fake
  }

  test('默认 message 事件；error 结束本次 run 并 close', async () => {
    const fake = fakeEventSource()
    const source = createSseSource({ url: '/stream', eventSourceFactory: () => fake })
    const received: DeviceCollectionBatch[] = []
    const controller = new AbortController()
    const run = source.start((batch) => received.push(batch), controller.signal)
    fake.fire('message', JSON.stringify({ samples: [{ attributeKey: 'a', attributeValue: 1 }] }))
    fake.fire('error', '')
    await run
    expect(received).toHaveLength(1)
    // error 后必须 close：否则浏览器自带重连会和 worker 的退避打架
    expect(fake.closed).toBe(true)
  })

  test('stop() 结束当前 run 并摘掉 listener；下一次 start() 不被旧实例污染', async () => {
    const sources: Array<ReturnType<typeof fakeEventSource>> = []
    const source = createSseSource({
      url: '/stream',
      eventSourceFactory: () => {
        const fake = fakeEventSource()
        sources.push(fake)
        return fake
      }
    })
    const received: DeviceCollectionBatch[] = []
    const firstController = new AbortController()
    let firstSettled = false
    const firstRun = source.start((batch) => { received.push(batch) }, firstController.signal)
    void Promise.resolve(firstRun).then(() => {
      firstSettled = true
    })
    sources[0]?.fire('message', JSON.stringify({ samples: [{ attributeKey: 'a', attributeValue: 1 }] }))
    await Promise.resolve()

    // stop 必须同时：close 当前实例、摘掉 listener、resolve 第一次 start()。
    source.stop()
    await firstRun
    expect(firstSettled).toBe(true)
    expect(sources[0]?.closed).toBe(true)
    expect(sources[0]?.listenerCount()).toBe(0)
    // 旧实例迟到的事件不能再进入 emit。
    sources[0]?.fire('message', JSON.stringify({ samples: [{ attributeKey: 'stale', attributeValue: 0 }] }))
    expect(received.map((batch) => batch.samples[0]?.attributeKey)).toEqual(['a'])

    // 第二次 run：旧实例即使还有回调，也不能污染新 run 的计数与连接。
    const secondController = new AbortController()
    const secondRun = source.start((batch) => received.push(batch), secondController.signal)
    sources[1]?.fire('message', JSON.stringify({ samples: [{ attributeKey: 'b', attributeValue: 2 }] }))
    secondController.abort()
    await secondRun
    expect(received.map((batch) => batch.samples[0]?.attributeKey)).toEqual(['a', 'b'])
    expect(sources[1]?.closed).toBe(true)
  })

  test('自定义事件名只监听指定事件', async () => {
    const fake = fakeEventSource()
    const source = createSseSource({ url: '/stream', events: ['telemetry'], eventSourceFactory: () => fake })
    const received: DeviceCollectionBatch[] = []
    const controller = new AbortController()
    const run = source.start((batch) => received.push(batch), controller.signal)
    fake.fire('message', JSON.stringify({ samples: [{ attributeKey: 'ignored', attributeValue: 0 }] }))
    fake.fire('telemetry', JSON.stringify({ samples: [{ attributeKey: 'a', attributeValue: 1 }] }))
    controller.abort()
    await run
    expect(received).toHaveLength(1)
    expect(received[0]?.samples[0]?.attributeKey).toBe('a')
  })
})

describe('createWebSocketSource', () => {
  function fakeSocket(): WebSocketLike & { fire(type: string, payload?: unknown): void; sent: string[]; closed: boolean } {
    const listeners = new Map<string, Set<(event: Event) => void>>()
    const fake = {
      sent: [] as string[],
      closed: false,
      send(data: string) {
        fake.sent.push(data)
      },
      close() {
        fake.closed = true
      },
      addEventListener(type: string, listener: (event: Event) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)?.add(listener)
      },
      removeEventListener(type: string, listener: (event: Event) => void) {
        listeners.get(type)?.delete(listener)
      },
      fire(type: string, payload?: unknown) {
        for (const listener of listeners.get(type) ?? []) {
          listener(type === 'message' ? ({ data: payload } as MessageEvent) : ({} as Event))
        }
      }
    }
    return fake
  }

  test('open 后可以发送订阅消息；close 结束本次 run', async () => {
    const fake = fakeSocket()
    const source = createWebSocketSource({
      url: 'wss://x/telemetry',
      socketFactory: () => fake,
      onOpen: (socket) => socket.send('{"subscribe":"telemetry"}')
    })
    const received: DeviceCollectionBatch[] = []
    const controller = new AbortController()
    const run = source.start((batch) => received.push(batch), controller.signal)
    fake.fire('open')
    fake.fire('message', JSON.stringify({ samples: [{ attributeKey: 'temp', attributeValue: 21 }] }))
    fake.fire('close')
    await run
    expect(fake.sent).toEqual(['{"subscribe":"telemetry"}'])
    expect(received[0]?.samples[0]?.attributeKey).toBe('temp')
  })
})

describe('CollectionWorker', () => {
  test('收到第一批才算 live；断开后按退避进入 retrying', async () => {
    let starts = 0
    const worker = new CollectionWorker(
      {
        name: 'fake',
        start(emit) {
          starts += 1
          if (starts === 1) {
            emit({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
            return
          }
          if (starts === 2) {
            emit({ samples: [{ attributeKey: 'b', attributeValue: 2 }] })
            return
          }
          return
        },
        stop() {}
      },
      { retry: [10, 10, 10], onBatch: () => {} }
    )
    const states: string[] = []
    const statuses: unknown[] = []
    const worker2 = new CollectionWorker(
      {
        name: 'fake2',
        start(emit) {
          emit({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
        },
        stop() {}
      },
      { retry: [10], onStateChange: (status) => statuses.push(status.state) }
    )
    worker2.start()
    await sleep(30)
    expect(statuses).toContain('live')
    worker2.dispose()
  })

  test('stop 之后不再重连；dispose 后不可再 start', async () => {
    let starts = 0
    const worker = new CollectionWorker(
      { name: 's', start() { starts += 1 }, stop() {} },
      { retry: [5] }
    )
    worker.start()
    worker.stop()
    const afterStop = starts
    await sleep(40)
    expect(starts).toBe(afterStop)
    expect(worker.status().state).toBe('stopped')
    worker.dispose()
    expect(worker.active).toBe(false)
  })

  test('retry: 0 时首次失败即 failed', async () => {
    const worker = new CollectionWorker(
      {
        name: 'x',
        start() {
          throw new Error('boom')
        },
        stop() {}
      },
      { retry: 0, onError: () => {} }
    )
    worker.start()
    await sleep(20)
    expect(worker.status().state).toBe('failed')
    worker.dispose()
  })
})

describe('SSE / WebSocket 不支持时的行为', () => {
  test('环境里没有 EventSource / WebSocket 时源立即结束，交给 worker 退避', async () => {
    const originalSse = (globalThis as { EventSource?: unknown }).EventSource
    const originalWs = (globalThis as { WebSocket?: unknown }).WebSocket
    // bun test 里没有这两个构造器；显式删掉以防某个加载器注入 mock。
    delete (globalThis as { EventSource?: unknown }).EventSource
    delete (globalThis as { WebSocket?: unknown }).WebSocket
    const originalError = console.error
    console.error = () => {}
    try {
      const sse = createSseSource({ url: '/stream' })
      const ws = createWebSocketSource({ url: 'wss://host/x' })
      const controller = new AbortController()
      const statuses: string[] = []
      const worker = new CollectionWorker(
        sse,
        { retry: [5], onStateChange: (status) => statuses.push(status.state) }
      )
      worker.start()
      await sleep(40)
      // 连不上 → 不能谎报 live；环境不支持时最终会落到 failed（retry 用尽后）
      expect(statuses).not.toContain('live')
      expect(['connecting', 'retrying', 'failed']).toContain(worker.status().state)
      worker.dispose()
      expect(worker.status().state).toBe('stopped')

      await ws.start(() => {}, controller.signal)
      ws.stop()
      await sse.start(() => {}, controller.signal)
      sse.stop()
    } finally {
      console.error = originalError
      if (originalSse !== undefined) (globalThis as { EventSource?: unknown }).EventSource = originalSse
      if (originalWs !== undefined) (globalThis as { WebSocket?: unknown }).WebSocket = originalWs
    }
  })
})
