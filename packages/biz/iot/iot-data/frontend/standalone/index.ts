/**
 * `@zjarlin/iot-data-ui/standalone`
 *
 * 独立消费入口：一个依赖、一行渲染、一行注册路由，自带采集 worker。
 *
 * 运行时前提只有 `vue`（peer）。**不要求任何 UI 框架**：页面用语义化 HTML +
 * 自带 CSS，`element-plus` 只是宿主主题的可选输入（`--el-*` 变量）。
 */
export {
  createIotData,
  renderIotDataPage,
  registerIotDataRoutes,
  type IotDataMountHandle,
  type IotDataOptions,
  type IotDataRuntime
} from './runtime.ts'
export { createIotDataPageComponent, mountIotDataPage, type IotDataPageComponentOptions } from './render.ts'
export { CollectionBridge } from './bridge.ts'
// 采集 worker：轮询 / SSE / WebSocket 三种源 + 重连退避 + 有界队列
export {
  BatchQueue,
  CollectionWorker,
  canStartCollecting,
  createNpmCollection,
  createPollingSource,
  createSseSource,
  createWebSocketSource,
  DEFAULT_MAX_SAMPLES_PER_BATCH,
  DEFAULT_QUEUE_LIMIT,
  DEFAULT_RETRY_DELAYS,
  isBatchLike,
  isRecordLike,
  recordsToBatches,
  retryDelayOf,
  toBatches,
  type CollectionSource,
  type CollectionSourceEmit,
  type CollectionWorkerErrorHandler,
  type CollectionWorkerHooks,
  type CollectionWorkerOptions,
  type CollectionWorkerState,
  type CollectionWorkerStatus,
  type EventSourceLike,
  type FetchLike,
  type NpmCollection,
  type NpmCollectionOptions,
  type PollingSourceOptions,
  type SseSourceOptions,
  type WebSocketLike,
  type WebSocketSourceOptions
} from './worker/index.ts'
export type { IotDataWorkerLike } from './runtime.ts'
export {
  createIotDataRoute,
  registerIotDataRoute,
  type IotDataRouteOptions,
  type IotDataRouteRecord,
  type IotDataRouter
} from './router.ts'
export {
  createSpiIotDeviceDataService,
  emptyDeviceDataRecord
} from './service.ts'
export {
  createMemoryDeviceCollection,
  DEFAULT_MAX_RECORDS,
  MemoryDeviceCollection,
  stringifySampleValue,
  type MemoryDeviceCollectionOptions
} from './memory-collection.ts'
export {
  createHttpDeviceCollection,
  type HttpDeviceCollectionOptions
} from './http-collection.ts'
export { formatDateTime, timeValue } from './format.ts'
export { DEFAULT_PAGE_SIZE, normalizeQuery } from './query.ts'
export {
  IOT_DATA_PAGE_CSS,
  IOT_DATA_PAGE_STYLE_ID,
  injectIotDataStyles
} from './styles.ts'
export {
  DEFAULT_IOT_DATA_TEXTS,
  resolveIotDataTexts,
  type IotDataTexts
} from './texts.ts'
export { default as DeviceDataPage } from './DeviceDataPage.vue'
export type {
  DeviceCollectionBatch,
  DeviceCollectionHooks,
  DeviceCollectionListener,
  DeviceCollectionMode,
  DeviceCollectionSample,
  DeviceCollectionSink,
  DeviceCollectionSpi,
  DeviceDataPage as DeviceDataPageResult,
  DeviceDataQuery,
  EntityId,
  EntityInput,
  IotDeviceDataRecord,
  IotDeviceDataService,
  PageResult
} from '../../shared/index.ts'
