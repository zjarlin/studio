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
 *
 * 生命周期按 **run** 隔离：每次 `start()` 有自己的 `EventSource`、listener 集合与
 * `finish()`。`stop()` 必须结束当前 run（resolve 第一次 `start()` 的 Promise 并摘掉
 * 全部 listener），否则旧的 message / error 回调会在下一轮 `start()` 后继续把
 * 数据送进来，且第一次 run 的 Promise 永远不落定。
 */
export function createSseSource(options: SseSourceOptions): CollectionSource {
  const name = options.name ?? 'sse'
  /** 当前 run 的清理入口；`undefined` 表示没有在途连接。 */
  let finishCurrent: (() => void) | undefined

  return {
    name,
    start(emit, signal) {
      // 上一轮若还挂着（正常路径下 worker 会先 stop），先收干净再开新连接。
      finishCurrent?.()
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
        const events = options.events && options.events.length > 0 ? options.events : ['message']
        const listeners = new Map<string, (event: MessageEvent) => void>()
        let finished = false

        const finish = (): void => {
          // 幂等：error / abort / stop 可能同时到达，listener 只摘一次。
          if (finished) return
          finished = true
          for (const [type, listener] of listeners) instance.removeEventListener(type, listener)
          listeners.clear()
          try {
            instance.close()
          } catch {
            // close 必须幂等且不抛。
          }
          signal.removeEventListener('abort', onAbort)
          if (finishCurrent === finish) finishCurrent = undefined
          resolve()
        }
        const onAbort = (): void => finish()
        finishCurrent = finish

        for (const type of events) {
          const listener = (event: MessageEvent): void => {
            if (finished || signal.aborted) return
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
        // 信号可能在本轮启动前就已取消（worker 的 run token 已推进）：补一次检查。
        if (signal.aborted) {
          finish()
          return
        }
        signal.addEventListener('abort', onAbort)
      })
    },
    stop() {
      // 只结束当前 run：旧实现把「已停止」放在整个 source 上，第二次 start() 又把它
      // 重置为 false，于是旧实例的 listener 被重新唤醒。
      const finish = finishCurrent
      finishCurrent = undefined
      finish?.()
    }
  }
}
