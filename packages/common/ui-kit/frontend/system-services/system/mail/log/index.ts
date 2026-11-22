import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface MailLogVO {
  id: number
  userId: number
  userType: number
  toMail: string
  accountId: number
  fromMail: string
  templateId: number
  templateCode: string
  templateNickname: string
  templateTitle: string
  templateContent: string
  templateParams: string
  sendStatus: number
  sendTime: Date
  sendMessageId: string
  sendException: string
}

// 查询邮件日志列表

// 查询邮件日志详情

/**
 * createMailLogApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createMailLogApi(transport: SystemTransport) {
  const request = transport

  const getMailLogPage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/mail-log/page', params })
  }

  const getMailLog = async (id: number) => {
    return await request.get({ url: '/system/mail-log/get?id=' + id })
  }

  return {
    getMailLogPage,
    getMailLog,
  }
}
