import type { SystemPageParam, SystemTransport } from '../transport.ts'

// 文件预签名地址 Response VO
export interface FilePresignedUrlRespVO {
  // 文件配置编号
  configId: number
  // 文件上传 URL
  uploadUrl: string
  // 文件 URL
  url: string
  // 文件路径
  path: string
}

// 查询文件列表

// 删除文件

// 批量删除文件

// 获取文件预签名地址

// 创建文件

// 上传文件

// 上传文件夹

/**
 * createFileApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createFileApi(transport: SystemTransport) {
  const request = transport

  const getFilePage = (params: SystemPageParam) => {
    return request.get({ url: '/infra/file/page', params })
  }

  const deleteFile = (id: number) => {
    return request.delete({ url: '/infra/file/delete?id=' + id })
  }

  const deleteFileList = (ids: number[]) => {
    return request.delete({ url: '/infra/file/delete-list', params: { ids: ids.join(',') } })
  }

  const getFilePresignedUrl = (
    name: string,
    directory?: string,
    keepOriginalName?: boolean
  ) => {
    return request.get<FilePresignedUrlRespVO>({
      url: '/infra/file/presigned-url',
      params: { name, directory, keepOriginalName }
    })
  }

  const createFile = (data: any) => {
    return request.post({ url: '/infra/file/create', data })
  }

  const updateFile = (data: any) => {
    return request.upload({ url: '/infra/file/upload', data })
  }

  const uploadFolder = (data: FormData) => {
    return request.upload({ url: '/infra/file/upload-folder', data })
  }

  return {
    getFilePage,
    deleteFile,
    deleteFileList,
    getFilePresignedUrl,
    createFile,
    updateFile,
    uploadFolder,
  }
}
