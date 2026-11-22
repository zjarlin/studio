import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface ApiAccessLogVO {
  id: number
  traceId: string
  userId: number
  userType: number
  applicationName: string
  requestMethod: string
  requestParams: string
  responseBody: string
  requestUrl: string
  userIp: string
  userAgent: string
  operateModule: string
  operateName: string
  operateType: number
  beginTime: Date
  endTime: Date
  duration: number
  resultCode: number
  resultMsg: string
  createTime: Date
}

// 查询列表API 访问日志

// 导出API 访问日志

/**
 * createApiAccessLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createApiAccessLogApi(transport: SystemTransport) {
  const request = transport

  const getApiAccessLogPage = (params: SystemPageParam) => {
    return request.get({ url: '/infra/api-access-log/page', params })
  }

  const exportApiAccessLog = (params: Record<string, unknown>) => {
    return request.download({ url: '/infra/api-access-log/export-excel', params })
  }

  return {
    getApiAccessLogPage,
    exportApiAccessLog,
  }
}
