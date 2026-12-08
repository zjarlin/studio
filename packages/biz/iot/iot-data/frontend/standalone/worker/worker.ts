import type { DeviceCollectionBatch } from '../../../shared/index.ts'
import { BatchQueue } from './queue.ts'
import type { CollectionSource } from './source.ts'
import {
  DEFAULT_QUEUE_LIMIT,
  retryDelayOf,
  type CollectionWorkerOptions,
  type CollectionWorkerState,
  type CollectionWorkerStatus
} from './types.ts'

/**
 * 采集 worker：把「数据源」变成「持续、可重连、有界的批次流」。
 *
 * 职责边界很清楚：
 * - **源**（`CollectionSource`）只负责连上、拿到原始数据、断线时返回；
 * - **worker** 负责重试退避、状态机、入站队列、样本计数与错误隔离。
 *
 * 使用方（页面 / 消费方）看到的只有三样东西：
 * `status()`、`onBatch` 钩子、以及可选的 `queue` 指标。它不需要知道是轮询、
 * SSE 还是 WebSocket。
 *
 * 生命周期：`start()` → 若干次「连上 / 断开 / 重连」→ `stop()`。
 * `stop()` 之后不再重连；`start()` 可再次启动（幂等）。
 */
export class CollectionWorker {
  /**
   * 初始就是 `stopped` 而不是 `connecting`：`autoStart: false`（以及 SSR）时它**确实没连**，
   * 报「连接中」会让页面撒谎。`start()` 才会切到 `connecting`。
   */
  private state: CollectionWorkerState = 'stopped'
  private disposed = false
  private running = false
  private runToken = 0
  private controller: AbortController | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private batches = 0
  private samples = 0
  private failures = 0
  private lastError: unknown
  private retryInMs: number | undefined
  private readonly queue: BatchQueue

  constructor(
    private readonly source: CollectionSource,
    private readonly options: CollectionWorkerOptions & {
      /** 批次真正抵达消费方时回调；`queue` 与页面刷新共用它。 */
      readonly onBatch?: (batch: DeviceCollectionBatch) => void
    } = {}
  ) {
    this.queue = new BatchQueue(
      (batch) => {
        this.batches += 1
        this.samples += batch.samples.length
        try {
          this.options.onBatch?.(batch)
        } catch (error) {
          this.report(error)
        }
      },
      {
        queueLimit: options.queueLimit ?? DEFAULT_QUEUE_LIMIT,
        maxSamplesPerBatch: options.maxSamplesPerBatch,
        onTruncate: (original, kept) => {
          console.warn(`[iot-data] 单批样本数 ${original} 超过上限，已截断为 ${kept}`)
        },
        onDrop: (dropped) => {
          if (dropped > 0) console.warn(`[iot-data] 采集队列积压，丢弃最旧 ${dropped} 批`)
        }
      }
    )
  }

  /** 数据源名字，用于日志。 */
  get name(): string {
    return this.source.name
  }

  /** 当前是否在「运行中 / 重试中」。 */
  get active(): boolean {
    return this.running && !this.disposed
  }

  /** 启动（幂等）：已启动时直接返回当前状态。 */
  start(): CollectionWorkerStatus {
    if (this.disposed) return this.status()
    if (this.running) return this.status()
    this.running = true
    this.failures = 0
    this.lastError = undefined
    this.retryInMs = undefined
    this.setState('connecting')
    void this.connect()
    return this.status()
  }

  /** 停止：断开连接、取消待重试、清空积压。之后 `start()` 可重新拉起。 */
  stop(): void {
    this.running = false
    this.runToken += 1
    this.clearRetry()
    this.controller?.abort()
    this.controller = undefined
    try {
      this.source.stop()
    } catch (error) {
      this.report(error)
    }
    this.queue.clear()
    this.retryInMs = undefined
    this.setState('stopped')
  }

  /** 永久销毁：停止后不再允许 `start()`。 */
  dispose(): void {
    if (this.disposed) return
    this.stop()
    this.disposed = true
  }

  /** 手动触发一次重连（例如页面从后台恢复）。 */
  reconnect(): void {
    if (!this.running || this.disposed) return
    this.clearRetry()
    this.controller?.abort()
    this.controller = undefined
    try {
      this.source.stop()
    } catch (error) {
      this.report(error)
    }
    void this.connect()
  }

  /** 当前状态快照；页面不会因为读它而触发请求。 */
  status(): CollectionWorkerStatus {
    return {
      state: this.state,
      batches: this.batches,
      samples: this.samples,
      failures: this.failures,
      error: this.lastError,
      retryInMs: this.retryInMs
    }
  }

  private async connect(): Promise<void> {
    if (!this.running || this.disposed) return
    const token = ++this.runToken
    const controller = new AbortController()
    this.controller = controller
    let connected = false

    const emit = (batch: DeviceCollectionBatch): void => {
      if (token !== this.runToken || this.disposed) return
      if (!connected) {
        connected = true
        this.failures = 0
        this.lastError = undefined
        this.retryInMs = undefined
        this.setState('live')
      }
      // 只入队；计数与 `onBatch` 由队列的 sink 统一执行一次，
      // 否则同一批会被回调两次（页面刷新一次、消费方钩子再收一次）。
      this.queue.push(batch)
    }

    try {
      const outcome = this.source.start(emit, controller.signal)
      if (outcome && typeof (outcome as Promise<void>).then === 'function') {
        // 流式源（SSE / WebSocket）的 `start` 在连接建立后才 resolve；
        // `resolve` 本身不算成功，必须收到第一批数据才算（否则「连上但没数据」会一直 connecting）。
        void (outcome as Promise<void>).then(
          () => {
            if (token !== this.runToken || this.disposed) return
            if (!connected) this.setState('retrying')
            this.scheduleRetry(++this.failures)
          },
          (error) => {
            if (token !== this.runToken || this.disposed) return
            this.report(error)
            this.scheduleRetry(++this.failures)
          }
        )
      }
    } catch (error) {
      this.report(error)
      this.scheduleRetry(++this.failures)
    }
  }

  private scheduleRetry(failures: number): void {
    if (!this.running || this.disposed) return
    this.clearRetry()
    const delay = retryDelayOf(this.options.retry, failures)
    this.lastError = this.lastError ?? new Error(`采集源 ${this.source.name} 已断开`)
    if (delay === 0) {
      this.retryInMs = undefined
      this.setState('failed')
      this.running = false
      return
    }
    this.retryInMs = delay
    this.setState('retrying')
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      this.retryInMs = undefined
      void this.connect()
    }, delay)
  }

  private clearRetry(): void {
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
    }
  }

  private setState(state: CollectionWorkerState): void {
    if (this.state === state) return
    this.state = state
    const status = this.status()
    try {
      this.options.onStateChange?.(status)
    } catch (error) {
      this.report(error)
    }
  }

  private report(error: unknown): void {
    this.lastError = error
    if (this.options.onError) {
      try {
        this.options.onError(error)
        return
      } catch {
        // 错误处理本身出错时退回 console，绝不能吞掉原始错误。
      }
    }
    console.error(`[iot-data] 采集源 ${this.source.name} 出错`, error)
  }
}
