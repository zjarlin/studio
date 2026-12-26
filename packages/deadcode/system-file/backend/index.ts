/**
 * `/infra/file` 的后端半边（8 条旧协议路由 + 两个服务）。
 *
 * 前端页面、`shared/index.ts` 与 `shared/api.ts`（浏览器 DI 适配器）都不在这里：
 * 那份 `di.ts` 属于浏览器形态，把它拉进服务端入口会把前端依赖带进后端。
 *
 * 路由的装载入口是 `./controllers`（`export` 里的 `"./controllers"`），
 * 这里只给「想按名字拿到服务/工厂」的调用方与用例。
 */

// 副作用 import：模块求值期注册 `STORAGE_PATH` / `MINIO_*`。
import './environment.ts'

export type {
  FileUploadInput,
  FileUploadOutput,
  FileUploadProgressOutput,
  StoredFileRow,
  StoredFileView,
} from './contract.ts'
export {
  FILE_NOT_EXISTS,
  FILE_PATH_EXISTS,
  STATUS_COMPLETED,
  STATUS_FAILED,
  STATUS_UPLOADING,
  STATUS_WAITING,
} from './contract.ts'
export {
  addStagedFileBytes,
  lenientBooleanOf,
  MAX_FILE_SIZE_BYTES,
  optionalTextOf,
  requiredLongOf,
  requiredTextOf,
  strictBooleanOf,
  validateFileContentLength,
} from './parameters.ts'
export { optionalTextOf as optionalRowTextOf, storedFileView } from './rows.ts'
export { sha256Hex } from './digest.ts'
// multipart 解析器已下沉到 `@zjarlin/platform-http/backend`（协议层共用一份），
// 这里**转出**而不是重命名导出：`system-file` 的调用点与用例历史上有引用它，
// 而转出之后仍然只有一份实现。
export {
  boundaryOf,
  isMultipartFormData,
  MULTIPART_PROBE,
  parseMultipartFormData,
  type MultipartPart,
} from '@zjarlin/platform-wire/backend'
export {
  completeFileName,
  contentDispositionOf,
  DEFAULT_CONTENT_TYPE,
  guessContentTypeOf,
  MIME_EXTENSIONS,
  resolveContentType,
  storedContentTypeOf,
  type StoredContentType,
} from './model/content-type.ts'
export {
  fileUploadProgressOutput,
  isTerminalStatus,
  progressSnapshotOf,
  requireUploadId,
  uploadProgressTtlMillis,
  uploadProgressTtlSeconds,
  type UploadProgressSnapshot,
} from './model/upload-progress.ts'
export { FileApplicationService, FileApplicationServiceImpl } from './service/file-application.ts'
export {
  PlatformFileStorageServiceImpl,
  FileStorageService,
} from './service/file-storage.ts'
export { storedFileResponse } from './service/file-content.ts'
export {
  FileUploadProgressService,
  PlatformFileUploadProgressService,
} from './service/upload-progress.ts'
export {
  CacheStore,
  InMemoryCacheStore,
  PlatformCacheStore,
  type CacheDbConnection,
} from './service/cache-store.ts'
export { FILE_ROUTE_KEY, fileHttpPlugin } from './route.ts'
export { StoredFileController } from './controller/file-controller.ts'
