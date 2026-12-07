/**
 * 运行期驱动的**后端专用**出口（`@zjarlin/iot-driver-ui/backend/runtime`）。
 *
 * 这里包含 SQL 端口、源码执行与 `node:crypto`，只能由宿主和采集 worker import。
 * 浏览器安全的 VO / HTTP 服务契约在 `@zjarlin/iot-driver-ui/shared`，两者不能合并：
 * 页面若顺着这个入口 import 一次 `RuntimeDriverService`，Vite 会把整条数据库与
 * 源码编译链拖进浏览器产物。
 */
export { RuntimeDriverService, RuntimeDriverServiceError } from './service.ts'
export type { EnabledSourceForWorker, RuntimeDriverServiceErrorCode } from './service.ts'
export {
  loadEnabledDriverSources,
  loadEnabledDriverSourcesLenient,
  listEnabledDriverSourceRows,
  type DriverSourceDbPort,
  type DriverSourceRow,
  type EnabledDriverSource,
} from './repository.ts'
export { driverDescriptorsForRequest, enabledRuntimeDescriptors, visibleDriverDirectoryForRequest } from './directory.ts'
export {
  libraryDescriptorOf,
  parseStoredDescriptor,
  runtimeDescriptorOf,
  runtimeDescriptorOfLibrary,
  serializeRuntimeDescriptor,
} from './descriptor.ts'
