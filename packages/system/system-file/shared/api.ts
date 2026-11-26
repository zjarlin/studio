import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  UploadFileApi,
  type FilePresignedUrlResult,
  type FileUploadInput,
  type UploadResponse
} from '@zjarlin/ui-kit/shared/upload'
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types/api'
import {
  FileLibraryService,
  FileConfigService,
  type FileConfigInput,
  type FileConfigVO,
  type FilePageFilter,
  type FileRecord
} from './index.ts'

@Single(UploadFileApi)
export class HttpFileUpload implements UploadFileApi {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {}

  getFilePresignedUrl(name: string, directory?: string, keepOriginalName?: boolean) {
    return this.request.get<FilePresignedUrlResult>({ url: '/infra/file/presigned-url', params: { name, directory, keepOriginalName } })
  }

  updateFile({ file, directory, keepOriginalName }: FileUploadInput) {
    const data = new FormData()
    data.append('file', file)
    if (directory !== undefined) data.append('directory', directory)
    if (keepOriginalName !== undefined) data.append('keepOriginalName', String(keepOriginalName))
    return this.request.upload<UploadResponse>({ url: '/infra/file/upload', data })
  }

  createFile(data: Record<string, unknown>) {
    return this.request.post<unknown>({ url: '/infra/file/create', data })
  }
}

@Single(FileLibraryService)
export class HttpFileLibrary implements FileLibraryService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {}

  getFilePage(params: FilePageFilter & { path?: string; type?: string }) {
    return this.request.get<PageResult<FileRecord>>({ url: '/infra/file/page', params })
  }

  deleteFile(id: EntityId) {
    return this.request.delete<unknown>({ url: '/infra/file/delete', params: { id } })
  }

  deleteFileList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/infra/file/delete-list', params: { ids: ids.join(',') } })
  }

  uploadFolder(data: FormData) {
    return this.request.upload<unknown>({ url: '/infra/file/upload-folder', data })
  }
}

@Single(FileConfigService)
export class HttpFileConfig implements FileConfigService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {}

  getFileConfigPage(params: FilePageFilter & { storage?: number }) {
    return this.request.get<PageResult<FileConfigVO>>({ url: '/infra/file-config/page', params })
  }

  getFileConfig(id: EntityId) {
    return this.request.get<FileConfigVO>({ url: '/infra/file-config/get', params: { id } })
  }

  updateFileConfigMaster(id: EntityId) {
    return this.request.put<unknown>({ url: '/infra/file-config/update-master', params: { id } })
  }

  createFileConfig(data: FileConfigInput) {
    return this.request.post<unknown>({ url: '/infra/file-config/create', data })
  }

  updateFileConfig(data: FileConfigInput) {
    return this.request.put<unknown>({ url: '/infra/file-config/update', data })
  }

  deleteFileConfig(id: EntityId) {
    return this.request.delete<unknown>({ url: '/infra/file-config/delete', params: { id } })
  }

  deleteFileConfigList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/infra/file-config/delete-list', params: { ids: ids.join(',') } })
  }

  testFileConfig(id: EntityId) {
    return this.request.get<string>({ url: '/infra/file-config/test', params: { id } })
  }
}
