/**
 * 采集 worker：把「URL / 连接」变成「持续的数据流」。
 *
 * 三层分工：
 * 1. 源（`CollectionSource`）：`createPollingSource` / `createSseSource` /
 *    `createWebSocketSource`，只负责连上、解析、断开；
 * 2. worker（`CollectionWorker`）：退避重连、状态机、有界入站队列；
 * 3. 集合（`createNpmCollection`）：把 worker 包装成 `DeviceCollectionSpi`，
 *    可直接当 `createIotData({ collection })` 用。
 */
export { CollectionWorker } from './worker.ts'
export { BatchQueue } from './queue.ts'
export {
  createNpmCollection,
  canStartCollecting,
  type NpmCollection,
  type NpmCollectionOptions
} from './collection.ts'
export { createPollingSource, type PollingSourceOptions, type FetchLike } from './polling.ts'
export { createSseSource, type SseSourceOptions, type EventSourceLike } from './sse.ts'
export { createWebSocketSource, type WebSocketSourceOptions, type WebSocketLike } from './websocket.ts'
export {
  DEFAULT_MAX_SAMPLES_PER_BATCH,
  DEFAULT_QUEUE_LIMIT,
  DEFAULT_RETRY_DELAYS,
  retryDelayOf,
  type CollectionWorkerHooks,
  type CollectionWorkerOptions,
  type CollectionWorkerState,
  type CollectionWorkerStatus,
  type CollectionWorkerErrorHandler
} from './types.ts'
export {
  isBatchLike,
  isRecordLike,
  recordsToBatches,
  toBatches,
  type CollectionSource,
  type CollectionSourceEmit
} from './source.ts'
