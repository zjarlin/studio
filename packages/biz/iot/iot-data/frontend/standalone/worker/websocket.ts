import type { DeviceCollectionBatch } from '../../../shared/index.ts'
import { toBatches, type CollectionSource } from './source.ts'

export interface WebSocketSourceOptions {
  /** 缺省 `websocket`。 */
  readonly name?: string
  /** WS 地址；函数形式在每次（重）连时重新求值。 */
  readonly url: string | (() => string)
  readonly protocols?: string | readonly string[]
  /**
   * 连接建立后要发的订阅/鉴权消息；函数形式每次连接重新求值。
   * 字符串原样发送，其它值会 `JSON.stringify`。
   */
  readonly onOpen?: (socket: WebSocketLike) => void
  /** 解析一条消息为批次；缺省 {@link toBatches}。返回 `[]` 表示忽略（心跳等）。 */
  readonly parse?: (payload: unknown, event: MessageEvent) => DeviceCollectionBatch[]
  /** 便于测试：注入自己的 WebSocket 实现。 */
  readonly socketFactory?: (url: string, protocols?: string | readonly string[]) => WebSocketLike
}

/** 只要求 `WebSocket` 的最小形状。 */
export interface WebSocketLike {
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: string, listener: (event: Event) => void): void
  removeEventListener(type: string, listener: (event: Event) => void): void
}

function decode(data: unknown): unknown {
  if (typeof data !== 'string') return undefined
  try {
    return JSON.parse(data)
  } catch {
    return undefined
  }
}

/**
 * 浏览器原生 `WebSocket` 数据源。
 *
 * 同样**不自己重连**：`close` / `error` 都结束本次 run，由 worker 按退避重新 `start()`。
 * 这样「断线 → 重连 → 恢复」在状态机里只有一条路径，页面上的「重试中」也可信。
 */
export function createWebSocketSource(options: WebSocketSourceOptions): CollectionSource {
  const name = options.name ?? 'websocket'
  let socket: WebSocketLike | undefined
  let stopped = false

  return {
    name,
    start(emit, signal) {
      stopped = false
      return new Promise<void>((resolve) => {
        if (typeof WebSocket !== 'function' && !options.socketFactory) {
          resolve()
          return
        }
        const url = typeof options.url === 'function' ? options.url() : options.url
        const factory =
          options.socketFactory ??
          ((target: string, protocols?: string | readonly string[]) =>
            protocols === undefined ? new WebSocket(target) : new WebSocket(target, protocols as string | string[]))
        let instance: WebSocketLike
        try {
          instance = factory(url, options.protocols)
        } catch (error) {
          console.error(`[iot-data] ${name} 建立连接失败`, error)
          resolve()
          return
        }
        socket = instance

        const detach = (): void => {
          instance.removeEventListener('open', onOpen)
          instance.removeEventListener('message', onMessage)
          instance.removeEventListener('error', onError)
          instance.removeEventListener('close', onClose)
          signal.removeEventListener('abort', onAbort)
        }
        const finish = (): void => {
          detach()
          try {
            instance.close()
          } catch {
            // close 必须幂等且不抛。
          }
          if (socket === instance) socket = undefined
          resolve()
        }
        const onAbort = (): void => finish()
        const onOpen = (): void => {
          if (stopped || signal.aborted) return
          try {
            options.onOpen?.(instance)
          } catch (error) {
            console.error(`[iot-data] ${name} 连接建立回调失败`, error)
          }
        }
        const onMessage = (event: Event): void => {
          if (stopped || signal.aborted) return
          const message = event as MessageEvent
          const payload = decode(message.data)
          const batches = options.parse ? options.parse(payload, message) : toBatches(payload)
          for (const batch of batches) emit(batch)
        }
        const onError = (): void => finish()
        const onClose = (): void => finish()

        instance.addEventListener('open', onOpen)
        instance.addEventListener('message', onMessage)
        instance.addEventListener('error', onError)
        instance.addEventListener('close', onClose)
        signal.addEventListener('abort', onAbort)
      })
    },
    stop() {
      stopped = true
      try {
        socket?.close()
      } catch {
        // 同上：close 不得抛。
      }
      socket = undefined
    }
  }
}
