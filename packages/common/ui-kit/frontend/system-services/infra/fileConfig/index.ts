import type { SystemPageParam, SystemTransport } from '../transport.ts'

export interface FileClientConfig {
  basePath: string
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
  domain: string
}

export interface FileConfigVO {
  id: number
  name: string
  storage?: number
  master: boolean
  visible: boolean
  config: FileClientConfig
  remark: string
  createTime: Date
}

// 查询文件配置列表

// 查询文件配置详情

// 更新文件配置为主配置

// 新增文件配置

// 修改文件配置

// 删除文件配置

// 批量删除文件配置

// 测试文件配置

/**
 * createFileConfigApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createFileConfigApi(transport: SystemTransport) {
  const request = transport

  const getFileConfigPage = (params: SystemPageParam) => {
    return request.get({ url: '/infra/file-config/page', params })
  }

  const getFileConfig = (id: number) => {
    return request.get({ url: '/infra/file-config/get?id=' + id })
  }

  const updateFileConfigMaster = (id: number) => {
    return request.put({ url: '/infra/file-config/update-master?id=' + id })
  }

  const createFileConfig = (data: FileConfigVO) => {
    return request.post({ url: '/infra/file-config/create', data })
  }

  const updateFileConfig = (data: FileConfigVO) => {
    return request.put({ url: '/infra/file-config/update', data })
  }

  const deleteFileConfig = (id: number) => {
    return request.delete({ url: '/infra/file-config/delete?id=' + id })
  }

  const deleteFileConfigList = (ids: number[]) => {
    return request.delete({ url: '/infra/file-config/delete-list', params: { ids: ids.join(',') } })
  }

  const testFileConfig = (id: number) => {
    return request.get({ url: '/infra/file-config/test?id=' + id })
  }

  return {
    getFileConfigPage,
    getFileConfig,
    updateFileConfigMaster,
    createFileConfig,
    updateFileConfig,
    deleteFileConfig,
    deleteFileConfigList,
    testFileConfig,
  }
}
