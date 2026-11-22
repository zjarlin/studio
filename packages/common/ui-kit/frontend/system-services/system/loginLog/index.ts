import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface LoginLogVO {
  id: number
  logType: number
  traceId: number
  userId: number
  userType: number
  username: string
  result: number
  status: number
  userIp: string
  userAgent: string
  createTime: Date
}

// 查询登录日志列表

// 导出登录日志

/**
 * createLoginLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createLoginLogApi(transport: SystemTransport) {
  const request = transport

  const getLoginLogPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/login-log/page', params })
  }

  const exportLoginLog = (params: Record<string, unknown>) => {
    return request.download({ url: '/system/login-log/export-excel', params })
  }

  return {
    getLoginLogPage,
    exportLoginLog,
  }
}
