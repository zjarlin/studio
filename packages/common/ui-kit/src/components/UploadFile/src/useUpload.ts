import axios from 'axios'
import { inject, type InjectionKey } from 'vue'
import type {
  UploadRawFile,
  UploadRequestOptions
} from 'element-plus/es/components/upload/src/upload'

/**
 * 文件预签名结果：字段与后端 `/infra/file/presigned-url` 契约一致。
 */
export interface FilePresignedUrlResult {
  configId: number
  uploadUrl: string
  url: string
  path: string
}

/**
 * 上传接口返回：`code === 0` 表示成功，`data` 为文件地址。
 */
export interface UploadResponse {
  code?: number
  data?: string
}

/**
 * 上传组件需要的文件接口。
 *
 * ui-kit 只声明契约，不 import 任何应用壳的 API 模块；
 * 由宿主在创建应用时通过 `UPLOAD_FILE_API` 注入自己的实现。
 */
export interface UploadFileApi {
  getFilePresignedUrl(
    name: string,
    directory?: string,
    keepOriginalName?: boolean
  ): Promise<FilePresignedUrlResult>
  updateFile(data: {
    file: UploadRawFile
    directory?: string
    keepOriginalName?: boolean
  }): Promise<UploadResponse>
  createFile?(data: Record<string, unknown>): unknown
}

/** 宿主注入上传接口的键：`app.provide(UPLOAD_FILE_API, fileApi)`。 */
export const UPLOAD_FILE_API: InjectionKey<UploadFileApi> = Symbol(
  'ui-kit:upload-file-api'
)

/**
 * 获得上传 URL
 */
export const getUploadUrl = (): string => {
  // 只在未注入 httpRequest 时作为 el-upload 的 action 展示用；
  // 真正的上传由宿主注入的 FileApi 完成。两个变量缺失时不要拼出 "undefined"。
  const base = (import.meta.env.VITE_BASE_URL as string | undefined) ?? ''
  const api = (import.meta.env.VITE_API_URL as string | undefined) ?? ''
  return `${base}${api}/infra/file/upload`
}

export const useUpload = (
  directory?: string,
  keepOriginalName: boolean | (() => boolean) = false
) => {
  const fileApi = inject(UPLOAD_FILE_API)
  if (!fileApi) {
    throw new Error(
      '[ui-kit] 上传组件缺少文件接口：请在宿主创建应用时执行 app.provide(UPLOAD_FILE_API, 文件 API)'
    )
  }

  // 后端上传地址
  const uploadUrl = getUploadUrl()
  // 是否使用前端直连上传
  const isClientUpload = UPLOAD_TYPE.CLIENT === import.meta.env.VITE_UPLOAD_TYPE
  // 重写ElUpload上传方法
  const httpRequest = async (options: UploadRequestOptions) => {
    const keepOriginalFileName = resolveKeepOriginalName(keepOriginalName)
    // 模式一：前端上传
    if (isClientUpload) {
      // 1.1 生成文件名称
      const fileName = await generateFileName(options.file)
      // 1.2 获取文件预签名地址
      const presignedInfo = await fileApi.getFilePresignedUrl(
        fileName,
        directory,
        keepOriginalFileName
      )
      // 1.3 上传文件（不能使用 ElUpload 的 ajaxUpload 方法的原因：其使用的是 FormData 上传，Minio 不支持）
      return axios
        .put(presignedInfo.uploadUrl, options.file, {
          headers: {
            'Content-Type': options.file.type
          }
        })
        .then(() => {
          // 1.4. 记录文件信息到后端（异步）
          createFile(fileApi, presignedInfo, options.file)
          // 通知成功，数据格式保持与后端上传的返回结果一致
          return { data: presignedInfo.url }
        })
    } else {
      // 模式二：后端上传
      // 重写 el-upload httpRequest 文件上传成功会走成功的钩子，失败走失败的钩子
      return new Promise((resolve, reject) => {
        fileApi
          .updateFile({ file: options.file, directory, keepOriginalName: keepOriginalFileName })
          .then((res) => {
            if (res.code === 0) {
              resolve(res)
            } else {
              reject(res)
            }
          })
          .catch((res) => {
            reject(res)
          })
      })
    }
  }

  return {
    uploadUrl,
    httpRequest
  }
}

const resolveKeepOriginalName = (keepOriginalName: boolean | (() => boolean)) => {
  return typeof keepOriginalName === 'function' ? keepOriginalName() : keepOriginalName
}

/**
 * 创建文件信息
 * @param fileApi 宿主注入的文件接口
 * @param vo 文件预签名信息
 * @param file 文件
 */
function createFile(fileApi: UploadFileApi, vo: FilePresignedUrlResult, file: UploadRawFile) {
  const fileVo = {
    configId: vo.configId,
    url: vo.url,
    path: vo.path,
    name: file.name,
    type: file.type,
    size: file.size
  }
  fileApi.createFile?.(fileVo)
  return fileVo
}

/**
 * 生成文件名称（使用算法SHA256）
 * @param file 要上传的文件
 */
async function generateFileName(file: UploadRawFile) {
  // // 读取文件内容
  // const data = await file.arrayBuffer()
  // const wordArray = CryptoJS.lib.WordArray.create(data)
  // // 计算SHA256
  // const sha256 = CryptoJS.SHA256(wordArray).toString()
  // // 拼接后缀
  // const ext = file.name.substring(file.name.lastIndexOf('.'))
  // return `${sha256}${ext}`
  return file.name
}

/**
 * 上传类型
 */
enum UPLOAD_TYPE {
  // 客户端直接上传（只支持S3服务）
  CLIENT = 'client',
  // 客户端发送到后端上传
  SERVER = 'server'
}
