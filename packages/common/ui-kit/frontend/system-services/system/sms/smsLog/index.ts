import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface SmsLogVO {
  id: number | null
  channelId: number | null
  channelCode: string
  templateId: number | null
  templateCode: string
  templateType: number | null
  templateContent: string
  templateParams: Map<string, object> | null
  apiTemplateId: string
  mobile: string
  userId: number | null
  userType: number | null
  sendStatus: number | null
  sendTime: Date | null
  apiSendCode: string
  apiSendMsg: string
  apiRequestId: string
  apiSerialNo: string
  receiveStatus: number | null
  receiveTime: Date | null
  apiReceiveCode: string
  apiReceiveMsg: string
  createTime: Date | null
}

// 查询短信日志列表

// 导出短信日志

/**
 * createSmsLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createSmsLogApi(transport: SystemTransport) {
  const request = transport

  const getSmsLogPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/sms-log/page', params })
  }

  const exportSmsLog = (params: Record<string, unknown>) => {
    return request.download({ url: '/system/sms-log/export-excel', params })
  }

  return {
    getSmsLogPage,
    exportSmsLog,
  }
}
