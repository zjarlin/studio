import type { DeviceCollectionBatch } from '../../../shared/index.ts'
import {
  DEFAULT_MAX_SAMPLES_PER_BATCH,
  DEFAULT_QUEUE_LIMIT
} from './types.ts'

/**
 * 采集批次的入站队列：worker 只管往里放，页面/消费方按自己的节奏取。
 *
 * 为什么需要它：MQTT/SSE 高频率推送时，`push()` 是同步的，而落库/刷新是异步的。
 * 没有队列时慢的一方会把快的一方按住（或让内存无界增长）。这里的语义是：
 * - 有界：超过 `queueLimit` 丢最旧的，保住「最新的数据一定看得到」；
 * - 可等：`drain()` 把当前积压一次性交给消费者，避免一批一次 `setTimeout`；
 * - 可截断：单批样本超过 `maxSamplesPerBatch` 时截断并在回调里报告。
 *
 * 它不是持久化队列：worker 重启会丢积压。要持久化就在 SPI 实现里落库。
 */
export class BatchQueue {
  private readonly items: DeviceCollectionBatch[] = []
  private drainScheduled = false

  constructor(
    private readonly sink: (batch: DeviceCollectionBatch) => void | Promise<void>,
    private readonly options: {
      readonly queueLimit?: number
      readonly maxSamplesPerBatch?: number
      readonly onDrop?: (dropped: number) => void
      readonly onTruncate?: (originalSamples: number, keptSamples: number) => void
      readonly schedule?: (run: () => void) => void
    } = {}
  ) {}

  get size(): number {
    return this.items.length
  }

  /**
   * 入队。同一次微任务里的多次 `push` 只会触发一次 `drain()`，
   * 批次顺序按入队顺序保序。
   */
  push(batch: DeviceCollectionBatch): void {
    const maxSamples = this.options.maxSamplesPerBatch ?? DEFAULT_MAX_SAMPLES_PER_BATCH
    let next = batch
    if (batch.samples.length > maxSamples) {
      next = { ...batch, samples: batch.samples.slice(0, maxSamples) }
      this.options.onTruncate?.(batch.samples.length, maxSamples)
    }
    this.items.push(next)
    const limit = normalizeLimit(this.options.queueLimit, DEFAULT_QUEUE_LIMIT)
    let dropped = 0
    while (this.items.length > limit) {
      this.items.shift()
      dropped += 1
    }
    if (dropped > 0) this.options.onDrop?.(dropped)
    this.scheduleDrain()
  }

  /** 清空积压；`stop()` 时调用。 */
  clear(): void {
    this.items.length = 0
  }

  /** 立刻把积压交给消费者；返回投递的批次数。 */
  drain(): number {
    if (this.items.length === 0) return 0
    const pending = this.items.splice(0, this.items.length)
    for (const batch of pending) {
      try {
        const outcome: unknown = this.sink(batch)
        // 消费者可能是 async：返回的 rejected promise 不能变成进程级未处理拒绝，
        // 也不能让一次失败打断后面的批次。
        if (isPromiseLike(outcome)) {
          void outcome.catch((error: unknown) => this.report(error))
        }
      } catch (error) {
        // 消费者（通常是 UI 监听器）抛错不能打断后续批次。
        this.report(error)
      }
    }
    return pending.length
  }

  private scheduleDrain(): void {
    if (this.drainScheduled) return
    this.drainScheduled = true
    const run = (): void => {
      this.drainScheduled = false
      this.drain()
    }
    const schedule =
      this.options.schedule ??
      (typeof queueMicrotask === 'function'
        ? (callback: () => void) => queueMicrotask(callback)
        : (callback: () => void) => setTimeout(callback, 0))
    schedule(run)
  }

  private report(error: unknown): void {
    if (typeof console !== 'undefined') console.error('[iot-data] 采集批次投递失败', error)
  }
}

/**
 * 队列上限必须是正整数。
 *
 * 旧实现直接拿 `queueLimit` 比较：传 `0` 或负数时 `while (length > limit)` 第一次
 * 就成立，但删到空数组后 `length > -1` 仍然成立，`shift()` 永远返回 undefined，
 * 同步死循环把整个页面冻住。0 / 负数 / 非整数 / NaN 一律回落到缺省值。
 */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> & { catch(onRejected: (error: unknown) => void): Promise<unknown> } {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { then?: unknown }).then === 'function'
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || Math.floor(value) < 1) return fallback
  return Math.floor(value)
}
