export interface FilePresignedUrlResult {
  configId: number
  uploadUrl: string
  url: string
  path: string
}

export interface UploadResponse {
  code?: number
  data?: string
}

export interface FileUploadInput {
  file: File
  directory?: string
  keepOriginalName?: boolean
}

/** 上传控件的窄契约；使用控件不需要文件列表、删除或存储配置权限。 */
export abstract class UploadFileApi {
  abstract getFilePresignedUrl(name: string, directory?: string, keepOriginalName?: boolean): Promise<FilePresignedUrlResult>
  abstract updateFile(data: FileUploadInput): Promise<UploadResponse>
  abstract createFile?(data: Record<string, unknown>): unknown
}
