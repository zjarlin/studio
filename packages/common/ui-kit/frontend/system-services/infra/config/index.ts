import type { SystemPageParam, SystemTransport } from '../transport.ts'

export interface ConfigVO {
  id: number | undefined
  category: string
  name: string
  key: string
  value: string
  type: number
  visible: boolean
  remark: string
  createTime: Date
}

// 查询参数列表

// 查询参数详情

// 根据参数键名查询参数值

// 新增参数

// 修改参数

// 删除参数

// 批量删除参数

// 导出参数

/**
 * createConfigApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createConfigApi(transport: SystemTransport) {
  const request = transport

  const getConfigPage = (params: SystemPageParam) => {
    return request.get({ url: '/infra/config/page', params })
  }

  const getConfig = (id: number) => {
    return request.get({ url: '/infra/config/get?id=' + id })
  }

  const getConfigKey = (configKey: string) => {
    return request.get({ url: '/infra/config/get-value-by-key?key=' + configKey })
  }

  const createConfig = (data: ConfigVO) => {
    return request.post({ url: '/infra/config/create', data })
  }

  const updateConfig = (data: ConfigVO) => {
    return request.put({ url: '/infra/config/update', data })
  }

  const deleteConfig = (id: number) => {
    return request.delete({ url: '/infra/config/delete?id=' + id })
  }

  const deleteConfigList = (ids: number[]) => {
    return request.delete({ url: '/infra/config/delete-list', params: { ids: ids.join(',') } })
  }

  const exportConfig = (params: Record<string, unknown>) => {
    return request.download({ url: '/infra/config/export-excel', params })
  }

  return {
    getConfigPage,
    getConfig,
    getConfigKey,
    createConfig,
    updateConfig,
    deleteConfig,
    deleteConfigList,
    exportConfig,
  }
}
