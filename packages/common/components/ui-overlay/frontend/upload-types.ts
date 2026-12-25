// 上传域通用形状（原 element-plus/es/components/upload/src/upload 的类型）。
// 无头层不依赖 Element Plus：这里只保留控件之间实际用到的字段。
export interface UploadRawFile extends File {
  uid?: number
}

export interface UploadUserFile {
  name?: string
  url?: string
  response?: unknown
  status?: 'ready' | 'uploading' | 'success' | 'fail'
  uid?: number
  raw?: UploadRawFile
}

export interface UploadFile {
  name?: string
  url?: string
  status?: 'ready' | 'uploading' | 'success' | 'fail'
  uid?: number
  response?: unknown
}

export interface UploadRequestOptions {
  file: UploadRawFile
  data?: unknown
  filename?: string
}

export interface UploadProps {
  beforeUpload?: (file: UploadRawFile) => boolean | void | Promise<boolean | void>
  onSuccess?: (response: unknown, file?: UploadUserFile, list?: UploadUserFile[]) => void
  onError?: (error: unknown, file?: UploadUserFile, list?: UploadUserFile[]) => void
  onExceed?: (files: File[], list?: UploadUserFile[]) => void
  onPreview?: (file: UploadUserFile) => void
  onRemove?: (file: UploadUserFile, list?: UploadUserFile[]) => void
}

export interface UploadInstance {
  submit: () => void
  clearFiles: () => void
  abort: () => void
  handleStart?: (file: UploadRawFile) => void
  handleRemove?: (file: UploadUserFile) => void
}

export interface TableInstance {
  $el?: HTMLElement
  clearSelection?: () => void
  toggleRowSelection?: (row: unknown, selected?: boolean) => void
  setCurrentRow?: (row: unknown) => void
  sort?: (prop: string, order: 'ascending' | 'descending') => void
}
