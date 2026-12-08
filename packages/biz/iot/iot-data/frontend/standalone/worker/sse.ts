import type { DeviceCollectionBatch } from '../../../shared/index.ts'
import { toBatches, type CollectionSource } from './source.ts'

export interface SseSourceOptions {
  /** 缺省 `sse`。 */
  readonly name?: string
  /** SSE 地址；函数形式在每次（重）连时重新求值（例如带 token）。 */
  readonly url: string | (() => string)
  /**
   * 只监听这些事件名；缺省监听默认 `message` 事件。
   * 后端如果用 `event: telemetry` 分发，这里传 `['telemetry']`。
   */
  readonly events?: readonly string[]
  readonly withCredentials?: boolean
  /**
   * 解析单条事件为批次；缺省 {@link toBatches}（支持 `{ data }` / `{ list }` 信封
   * 与批次数组）。返回 `[]` 表示这条事件不是数据（例如心跳）。
   */
  readonly parse?: (payload: unknown, event: MessageEvent) => DeviceCollectionBatch[]
  /** 便于测试：注入自己的 EventSource 实现。 */
  readonly eventSourceFactory?: (url: string) => EventSourceLike
}

/** 只要求 `EventSource` 的最小形状，便于测试与非浏览器环境注入。 */
export interface EventSourceLike {
  addEventListener(type: string, listener: (event: MessageEvent) => void): void
  removeEventListener(type: string, listener: (event: MessageEvent) => void): void
  close(): void
}

function decode(data: string): unknown {
  try {
    return JSON.parse(data)
  } catch {
    return undefined
  }
}

/**
 * 浏览器原生 `EventSource` 数据源。
 *
 * 注意 `EventSource` 自带自动重连，这里**关掉它**（构造后一旦 `error` 就 `close()`），
 * 统一交给 worker 的退避策略：否则会出现「浏览器 3 秒重连 + worker 30 秒退避」两套节奏，
 * 且状态机无法如实反映当前在做什么。
 */
export function createSseSource(options: SseSourceOptions): CollectionSource {
  const name = options.name ?? 'sse'
  let source: EventSourceLike | undefined
  let stopped = false

  return {
    name,
    start(emit, signal) {
      stopped = false
      return new Promise<void>((resolve) => {
        if (typeof EventSource !== 'function' && !options.eventSourceFactory) {
          resolve()
          return
        }
        const url = typeof options.url === 'function' ? options.url() : options.url
        const factory =
          options.eventSourceFactory ??
          ((target: string) => new EventSource(target, { withCredentials: options.withCredentials }))
        let instance: EventSourceLike
        try {
          instance = factory(url)
        } catch (error) {
          console.error(`[iot-data] ${name} 建立连接失败`, error)
          resolve()
          return
        }
        source = instance
        const events = options.events && options.events.length > 0 ? options.events : ['message']
        const listeners = new Map<string, (event: MessageEvent) => void>()

        const finish = (): void => {
          for (const [type, listener] of listeners) instance.removeEventListener(type, listener)
          listeners.clear()
          try {
            instance.close()
          } catch {
            // close 必须幂等且不抛。
          }
          if (source === instance) source = undefined
          signal.removeEventListener('abort', onAbort)
          resolve()
        }
        const onAbort = (): void => finish()

        for (const type of events) {
          const listener = (event: MessageEvent): void => {
            if (stopped || signal.aborted) return
            const payload = decode(String(event.data ?? ''))
            const batches = options.parse ? options.parse(payload, event) : toBatches(payload)
            for (const batch of batches) emit(batch)
          }
          listeners.set(type, listener)
          instance.addEventListener(type, listener)
        }
        // `error` 同时表示「连不上」与「连接被服务端断开」，两者都交给 worker 退避。
        const onError = (): void => finish()
        instance.addEventListener('error', onError as unknown as (event: MessageEvent) => void)
        listeners.set('error', onError as unknown as (event: MessageEvent) => void)
        signal.addEventListener('abort', onAbort)
      })
    },
    stop() {
      stopped = true
      try {
        source?.close()
      } catch {
        // 同上：close 不得抛。
      }
      source = undefined
    }
  }
}
