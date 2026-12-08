import type {
  DeviceCollectionBatch,
  DeviceCollectionSample,
  EntityId
} from '../../../shared/index.ts'

/**
 * 采集**源**：把它接上就能持续产出批次。
 *
 * 三种内置实现覆盖绝大多数场景：
 * - `createPollingSource`：定时 GET/POST，适合「后端已有 `/iot/device-data/page`」；
 * - `createSseSource`：浏览器原生 `EventSource`，适合后端推流；
 * - `createWebSocketSource`：浏览器原生 `WebSocket`，适合双向/低延迟。
 *
 * 自己实现也只要满足这个接口：`start` 里建立连接并把批次交给 `emit`，
 * 返回的 `stop` 负责断开。**不要**自己重试 —— 重连退避、状态机都在 worker 里。
 */
export interface CollectionSource {
  /** 唯一名字，用于日志与状态展示。 */
  readonly name: string
  /**
   * 启动连接。
   *
   * 实现方在拿到数据时调用 `emit(batch)`；连接断了就返回（或让 Promise reject），
   * worker 会按退避策略重新调用 `start`。
   */
  start(emit: CollectionSourceEmit, signal: AbortSignal): void | Promise<void>
  /** 主动断开；必须幂等，且不能抛错。 */
  stop(): void
}

export type CollectionSourceEmit = (batch: DeviceCollectionBatch) => void

/** 判定一个值像不像「批次」：给自定义数据源一个宽松但明确的入口。 */
export function isBatchLike(value: unknown): value is DeviceCollectionBatch {
  if (!value || typeof value !== 'object') return false
  const samples = (value as { samples?: unknown }).samples
  return Array.isArray(samples)
}

/** 判定一个值像不像「一条遥测记录」（后端的读侧投影）：有 `attributeKey` + `attributeValue`。 */
export function isRecordLike(value: unknown): value is DeviceCollectionSample & {
  readonly id?: EntityId
  readonly deviceId?: EntityId
  readonly uploadTime?: string | number | Date
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.attributeKey === 'string' && 'attributeValue' in record
}

/**
 * 把「扁平的记录数组」收成批次：同一个 `deviceId` + 同一个采集时间的记录合成一批。
 *
 * 这是「不挑剔后端」的关键一条：后端最常见的返回是
 * `{ code, data: { list: [{ id, deviceId, attributeKey, attributeValue, uploadTime }] } }`
 * （本项目自己的 `/iot/device-data/page` 就是这样），而不是 `{ samples: [...] }`。
 * 消费方只要把地址给进来，不需要先写一层 `parse`。
 */
export function recordsToBatches(records: readonly unknown[]): DeviceCollectionBatch[] {
  const groups = new Map<string, { deviceId?: EntityId; collectedAt?: string | number | Date; samples: DeviceCollectionSample[] }>()
  for (const item of records) {
    if (!isRecordLike(item)) continue
    const key = `${String(item.deviceId ?? '')}@${String(item.uploadTime ?? '')}`
    let group = groups.get(key)
    if (!group) {
      group = { deviceId: item.deviceId, collectedAt: item.uploadTime, samples: [] }
      groups.set(key, group)
    }
    group.samples.push({
      id: item.id,
      deviceId: item.deviceId,
      attributeKey: item.attributeKey,
      attributeValue: item.attributeValue,
      description: item.description,
      uploadTime: item.uploadTime
    })
  }
  return [...groups.values()].filter((group) => group.samples.length > 0)
}

const ENVELOPE_KEYS = ['data', 'list', 'records', 'items', 'rows', 'batch', 'batches'] as const

/**
 * 把任意解析结果收成批次数组。能吃的形状：
 *
 * - 单批 `{ samples: [...] }`、批次数组；
 * - 扁平记录数组 `[{ attributeKey, attributeValue, ... }]`（自动合成批次）；
 * - `{ data }` / `{ list }` / `{ records }` / `{ items }` / `{ rows }` / `{ code, data }` 信封。
 *
 * 认不出来的返回 `[]`，worker 视为「这批没数据」而不是报错 —— 心跳消息、空分页都用同一条路。
 */
export function toBatches(value: unknown): DeviceCollectionBatch[] {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) {
    // 先按「扁平记录数组」判：否则每个记录都会被当成单条记录、收成 N 个单样本批次。
    if (value.length > 0 && value.every((item) => isRecordLike(item))) {
      return recordsToBatches(value)
    }
    return value.flatMap((item) => toBatches(item))
  }
  if (isBatchLike(value)) return [value]
  if (isRecordLike(value)) return recordsToBatches([value])
  if (typeof value === 'object') {
    for (const key of ENVELOPE_KEYS) {
      if (key in (value as Record<string, unknown>)) {
        const nested = toBatches((value as Record<string, unknown>)[key])
        if (nested.length > 0) return nested
      }
    }
  }
  return []
}
