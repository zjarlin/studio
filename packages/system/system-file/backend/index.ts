/**
 * `/infra/file` 的后端半边（8 条旧协议路由 + 两个服务）。
 *
 * 前端页面、`shared/index.ts` 与 `backend/di.ts`（浏览器 DI 适配器）都不在这里：
 * 那份 `di.ts` 第一行 import 的是 `@zjarlin/cordis-ext/frontend`，把它拉进服务端
 * 入口会让 Cordis 的插件元数据被同名导出顶掉（见 `platform-http/shared/index.ts`
 * 关于「禁止 `export *`」的说明）。
 *
 * 路由的装载入口是 `./controllers`（`export` 里的 `"./controllers"`），
 * 这里只给「想按名字拿到服务/工厂」的调用方与用例。
 */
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
export {
  isMultipartFormData,
  parseMultipartFormData,
  type MultipartPart,
} from './multipart.ts'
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
export { FILE_ROUTE_KEY, fileRouteApp } from './route.ts'
export { StoredFileController } from './controller/file-controller.ts'
