import type { DeviceCollectionBatch } from '../../../shared/index.ts'

/**
 * 采集 worker 的状态。
 *
 * 页面上的「采集器：xxx」直接读它；消费方也可以订阅 `onStateChange` 做自己的告警。
 */
export type CollectionWorkerState =
  /** 首次连接尚未成功。 */
  | 'connecting'
  /** 已连接（SSE / WebSocket 已 open，或轮询已成功过一次）。 */
  | 'live'
  /** 连接断开，正在按退避重试。 */
  | 'retrying'
  /** 被 `stop()` 主动停止。 */
  | 'stopped'
  /** 不可恢复的失败（构造参数错误、环境不支持、`retry: 0` 且首次即失败）。 */
  | 'failed'

export interface CollectionWorkerStatus {
  readonly state: CollectionWorkerState
  /** 已经成功投递的批次数。 */
  readonly batches: number
  /** 已经投递的样本条数。 */
  readonly samples: number
  /** 连续失败次数；成功一次即归零。 */
  readonly failures: number
  /** 最近一次失败原因（成功后被清空）。 */
  readonly error?: unknown
  /** 下一次重试的等待毫秒数；只在 `retrying` 时有值。 */
  readonly retryInMs?: number
}

/** 不抛错、只报告异常；worker 内部所有异常都走这里。 */
export type CollectionWorkerErrorHandler = (error: unknown) => void

export interface CollectionWorkerHooks {
  /** 每成功解析出一批就调用一次（在入队之后、下一帧之前）。 */
  onBatch?(batch: DeviceCollectionBatch): void
  onStateChange?(status: CollectionWorkerStatus): void
  onError?(error: unknown): void
}

export interface CollectionWorkerOptions extends CollectionWorkerHooks {
  /**
   * 连续失败后的重试间隔（毫秒）。
   *
   * 数字 = 固定间隔；传数组 = 逐次取用，用完后停在最后一个值（指数退避也用它表达）。
   * 传 `0` = 不重试，首次失败即 `failed`。
   *
   * 缺省：`[1000, 2000, 4000, 8000, 15000, 30000]`（封顶 30s）。
   */
  readonly retry?: number | readonly number[]
  /** 单个数据源允许积压的批次上限；超过即丢弃最旧的（防止慢页面撑爆内存）。缺省 500。 */
  readonly queueLimit?: number
  /** 每批最多保留的样本数；超过即截断。缺省 5000。 */
  readonly maxSamplesPerBatch?: number
}

export const DEFAULT_RETRY_DELAYS: readonly number[] = [1000, 2000, 4000, 8000, 15000, 30000]
export const DEFAULT_QUEUE_LIMIT = 500
export const DEFAULT_MAX_SAMPLES_PER_BATCH = 5000

/** 解析一次重试等待；`retry: 0` 用 `Infinity` 之外的 0 表示「不重试」。 */
export function retryDelayOf(
  retry: number | readonly number[] | undefined,
  failures: number
): number {
  const plan = retry === undefined ? DEFAULT_RETRY_DELAYS : typeof retry === 'number' ? [retry] : retry
  if (plan.length === 0) return 0
  const index = Math.min(Math.max(0, failures - 1), plan.length - 1)
  const delay = Number(plan[index])
  return Number.isFinite(delay) && delay > 0 ? delay : 0
}
