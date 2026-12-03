import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface FileRecord {
  id: EntityId
  name?: string | null
  path: string
  url: string
  size: number
  type?: string | null
  createTime: string | number
}

export interface FileClientConfig {
  basePath?: string
  host?: string
  port?: number
  username?: string
  password?: string
  mode?: string
  endpoint?: string
  bucket?: string
  accessKey?: string
  accessSecret?: string
  enablePathStyleAccess?: boolean
  domain?: string
}

export interface FileConfigInput {
  id?: EntityId
  name: string
  storage?: number
  config: FileClientConfig
  remark: string
}

export interface FileConfigVO extends FileConfigInput {
  id: EntityId
  master: boolean
  visible: boolean
  createTime: string | number
}

export interface FilePageFilter {
  pageNo: number
  pageSize: number
  name?: string
  createTime?: string[]
}

export abstract class FileLibraryService {
  abstract getFilePage(params: FilePageFilter & { path?: string; type?: string }): Promise<PageResult<FileRecord>>
  abstract deleteFile(id: EntityId): Promise<unknown>
  abstract deleteFileList(ids: EntityId[]): Promise<unknown>
  abstract uploadFolder(data: FormData): Promise<unknown>
}

export abstract class FileConfigService {
  abstract getFileConfigPage(params: FilePageFilter & { storage?: number }): Promise<PageResult<FileConfigVO>>
  abstract getFileConfig(id: EntityId): Promise<FileConfigVO>
  abstract updateFileConfigMaster(id: EntityId): Promise<unknown>
  abstract createFileConfig(data: FileConfigInput): Promise<unknown>
  abstract updateFileConfig(data: FileConfigInput): Promise<unknown>
  abstract deleteFileConfig(id: EntityId): Promise<unknown>
  abstract deleteFileConfigList(ids: EntityId[]): Promise<unknown>
  abstract testFileConfig(id: EntityId): Promise<string>
}

/**
 * 带目录选择能力的 `<input type="file">`。
 *
 * `webkitdirectory` / `directory` 是 Chromium 的非标准属性，TS 的 `HTMLInputElement`
 * 里没有；上传文件夹必须设置它们，否则只能选单个文件。
 */
export type DirectoryInputElement = HTMLInputElement & {
  webkitdirectory: boolean
  directory: boolean
}

// 文件地址解析：把存储键 / `/infra/file/content/{id}` 落到本部署的 API 地址上。
// 它属于文件领域（只回答「这条文件地址怎么访问」），所以在文件包的 shared 导出。
export {
  absoluteApiFileUrl,
  formatStorageObjectPath,
  resolveApiFileUrl
} from '../frontend/file/file-path.ts'

// 「复制链接」的读写：非安全上下文里 `navigator.clipboard` 不存在，必须兜底，
// 且失败要让调用方看见（见该文件头）。
export { copyTextToClipboard } from '../frontend/file/clipboard.ts'
