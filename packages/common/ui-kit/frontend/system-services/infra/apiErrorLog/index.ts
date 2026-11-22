import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface ApiErrorLogVO {
  id: number
  traceId: string
  userId: number
  userType: number
  applicationName: string
  requestMethod: string
  requestParams: string
  requestUrl: string
  userIp: string
  userAgent: string
  exceptionTime: Date
  exceptionName: string
  exceptionMessage: string
  exceptionRootCauseMessage: string
  exceptionStackTrace: string
  exceptionClassName: string
  exceptionFileName: string
  exceptionMethodName: string
  exceptionLineNumber: number
  processUserId: number
  processStatus: number
  processTime: Date
  resultCode: number
  createTime: Date
}

// 查询列表API 访问日志

// 更新 API 错误日志的处理状态

// 导出API 访问日志

/**
 * createApiErrorLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createApiErrorLogApi(transport: SystemTransport) {
  const request = transport

  const getApiErrorLogPage = (params: SystemPageParam) => {
    return request.get({ url: '/infra/api-error-log/page', params })
  }

  const updateApiErrorLogPage = (id: number, processStatus: number) => {
    return request.put({
      url: '/infra/api-error-log/update-status?id=' + id + '&processStatus=' + processStatus
    })
  }

  const exportApiErrorLog = (params: Record<string, unknown>) => {
    return request.download({
      url: '/infra/api-error-log/export-excel',
      params
    })
  }

  return {
    getApiErrorLogPage,
    updateApiErrorLogPage,
    exportApiErrorLog,
  }
}
