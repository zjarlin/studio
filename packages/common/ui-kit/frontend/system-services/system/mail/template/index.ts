import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface MailTemplateVO {
  id: number
  name: string
  code: string
  accountId: number
  nickname: string
  title: string
  content: string
  params: string
  status: number
  remark: string
}

export interface MailSendReqVO {
  mail: string
  templateCode: string
  templateParams: Map<String, Object>
}

// 查询邮件模版列表

// 查询邮件模版详情

// 新增邮件模版

// 修改邮件模版

// 删除邮件模版

// 批量删除邮件模版

// 发送邮件

/**
 * createMailTemplateApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createMailTemplateApi(transport: SystemTransport) {
  const request = transport

  const getMailTemplatePage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/mail-template/page', params })
  }

  const getMailTemplate = async (id: number) => {
    return await request.get({ url: '/system/mail-template/get?id=' + id })
  }

  const createMailTemplate = async (data: MailTemplateVO) => {
    return await request.post({ url: '/system/mail-template/create', data })
  }

  const updateMailTemplate = async (data: MailTemplateVO) => {
    return await request.put({ url: '/system/mail-template/update', data })
  }

  const deleteMailTemplate = async (id: number) => {
    return await request.delete({ url: '/system/mail-template/delete?id=' + id })
  }

  const deleteMailTemplateList = async (ids: number[]) => {
    return await request.delete({ url: '/system/mail-template/delete-list', params: { ids: ids.join(',') } })
  }

  const sendMail = (data: MailSendReqVO) => {
    return request.post({ url: '/system/mail-template/send-mail', data })
  }

  return {
    getMailTemplatePage,
    getMailTemplate,
    createMailTemplate,
    updateMailTemplate,
    deleteMailTemplate,
    deleteMailTemplateList,
    sendMail,
  }
}
