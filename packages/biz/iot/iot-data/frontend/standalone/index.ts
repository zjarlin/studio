/**
 * `@zjarlin/iot-data-ui/standalone`
 *
 * 独立消费入口：一个依赖、一行渲染、一行注册路由。
 * 本文件不 import 任何 `@zjarlin/*` 宿主包 —— Vue + Element Plus 之外没有运行时前提。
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
  MemoryDeviceCollection,
  stringifySampleValue,
  type MemoryDeviceCollectionOptions
} from './memory-collection.ts'
export {
  createHttpDeviceCollection,
  type HttpDeviceCollectionOptions
} from './http-collection.ts'
export { CollectionBridge } from './bridge.ts'
export { formatDateTime, timeValue } from './format.ts'
export { DEFAULT_PAGE_SIZE, normalizeQuery } from './query.ts'
export { injectIotDataStyles } from './styles.ts'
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
