import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export type OperateLogVO = {
  id: number
  traceId: string
  userType: number
  userId: number
  userName: string
  type: string
  subType: string
  bizId: number
  action: string
  extra: string
  requestMethod: string
  requestUrl: string
  userIp: string
  userAgent: string
  creator: string
  creatorName: string
  createTime: Date
}

// 查询操作日志列表

// 导出操作日志

/**
 * createOperateLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createOperateLogApi(transport: SystemTransport) {
  const request = transport

  const getOperateLogPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/operate-log/page', params })
  }

  const exportOperateLog = (params: any) => {
    return request.download({ url: '/system/operate-log/export-excel', params })
  }

  return {
    getOperateLogPage,
    exportOperateLog,
  }
}
