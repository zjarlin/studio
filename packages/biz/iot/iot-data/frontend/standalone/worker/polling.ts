import type { DeviceCollectionBatch } from '../../../shared/index.ts'
import { toBatches, type CollectionSource, type CollectionSourceEmit } from './source.ts'

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface PollingSourceOptions {
  /** 缺省 `polling`。 */
  readonly name?: string
  /**
   * 轮询地址。可以是字符串，也可以是每次调用重新求值的函数（例如带动态 token、游标）。
   *
   * 期望返回「能解析成批次」的 JSON，见 {@link toBatches}：单批、批次数组、
   * `{ data: ... }` / `{ list: ... }` 信封都可以。
   */
  readonly url: string | (() => string)
  /** 缺省 `GET`。 */
  readonly method?: 'GET' | 'POST'
  /** POST 的请求体；给了就序列化成 JSON。 */
  readonly body?: unknown | (() => unknown)
  readonly headers?: Record<string, string> | (() => Record<string, string>)
  readonly credentials?: RequestCredentials
  /** 轮询间隔（毫秒），缺省 5000。 */
  readonly intervalMs?: number
  /** 便于测试或接入非浏览器 fetch。 */
  readonly fetcher?: FetchLike
  /**
   * 把响应体转成批次；缺省 {@link toBatches}。
   * 想按自己的协议解析（例如数组里每项是一条记录）时替换它。
   */
  readonly parse?: (payload: unknown, response: Response) => DeviceCollectionBatch[]
}

async function readJson(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type') ?? ''
  if (type.includes('json') || type === '') {
    return response.json().catch(() => undefined)
  }
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** 可被 `stop()` / `AbortSignal` 打断的等待。 */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms)
    function done(): void {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    if (signal.aborted) return done()
    signal.addEventListener('abort', done)
  })
}

/**
 * 定时轮询一个 HTTP 端点，把响应解析成采集批次。
 *
 * 「不挑剔后端」是这里的设计目标：
 * - 只要求返回 JSON；信封（`{ data }` / `{ list }`）由 {@link toBatches} 自动拆；
 * - 一次响应可以包含多批（数组），worker 会按顺序投递；
 * - 非 2xx、网络错误、解析失败都**结束本次 run**（不在这里重试），由 worker 按退避
 *   重新调用 `start()`。数据源里没有第二套重试逻辑，这是两者的唯一分工。
 */
export function createPollingSource(options: PollingSourceOptions): CollectionSource {
  const name = options.name ?? 'polling'
  const fetcher: FetchLike | undefined =
    options.fetcher ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  const interval = Math.max(200, Number(options.intervalMs ?? 5000))
  let stopped = false

  const tick = async (emit: CollectionSourceEmit, signal: AbortSignal): Promise<void> => {
    if (typeof fetcher !== 'function') {
      throw new Error('createPollingSource 需要 fetch：请传入 options.fetcher')
    }
    const url = typeof options.url === 'function' ? options.url() : options.url
    const method = options.method ?? 'GET'
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers ? (typeof options.headers === 'function' ? options.headers() : options.headers) : {}),
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {})
    }
    const response = await fetcher(url, {
      method,
      headers,
      credentials: options.credentials,
      signal,
      body:
        method === 'POST'
          ? JSON.stringify(typeof options.body === 'function' ? options.body() : (options.body ?? {}))
          : undefined
    })
    if (!response.ok) {
      throw new Error(`采集轮询失败：HTTP ${response.status} ${response.statusText}`)
    }
    const payload = await readJson(response)
    const batches = options.parse ? options.parse(payload, response) : toBatches(payload)
    for (const batch of batches) {
      if (signal.aborted) return
      emit(batch)
    }
  }

  return {
    name,
    /**
     * 返回的 Promise 在**本次 run 结束时** resolve。
     *
     * 任何失败都**不 reject**：worker 对 resolve/reject 的处理一致（都进入退避重连），
     * 而 reject 容易在消费方控制台留下未处理拒绝。失败原因通过 `console.error`
     * 与 worker 的状态机可见。
     */
    async start(emit, signal): Promise<void> {
      stopped = false
      while (!stopped && !signal.aborted) {
        try {
          await tick(emit, signal)
        } catch (error) {
          if (!stopped && !signal.aborted) {
            console.error(`[iot-data] ${name} 轮询失败，等待重连`, error)
          }
          return
        }
        if (stopped || signal.aborted) return
        await wait(interval, signal)
      }
    },
    stop() {
      stopped = true
    }
  }
}
