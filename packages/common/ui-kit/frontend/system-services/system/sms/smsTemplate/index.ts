import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface SmsTemplateVO {
  id?: number
  type?: number
  status: number
  code: string
  name: string
  content: string
  remark: string
  apiTemplateId: string
  channelId?: number
  channelCode?: string
  params?: string[]
  createTime?: Date
}

export interface SendSmsReqVO {
  mobile: string
  templateCode: string
  templateParams: Map<String, Object>
}

// 查询短信模板列表

// 查询短信模板详情

// 新增短信模板

// 修改短信模板

// 删除短信模板

// 批量删除短信模板

// 导出短信模板

// 发送短信

/**
 * createSmsTemplateApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createSmsTemplateApi(transport: SystemTransport) {
  const request = transport

  const getSmsTemplatePage = (params: SystemPageParam) => {
    return request.get({ url: '/system/sms-template/page', params })
  }

  const getSmsTemplate = (id: number) => {
    return request.get({ url: '/system/sms-template/get?id=' + id })
  }

  const createSmsTemplate = (data: SmsTemplateVO) => {
    return request.post({ url: '/system/sms-template/create', data })
  }

  const updateSmsTemplate = (data: SmsTemplateVO) => {
    return request.put({ url: '/system/sms-template/update', data })
  }

  const deleteSmsTemplate = (id: number) => {
    return request.delete({ url: '/system/sms-template/delete?id=' + id })
  }

  const deleteSmsTemplateList = (ids: number[]) => {
    return request.delete({ url: '/system/sms-template/delete-list', params: { ids: ids.join(',') } })
  }

  const exportSmsTemplate = (params: Record<string, unknown>) => {
    return request.download({
      url: '/system/sms-template/export-excel',
      params
    })
  }

  const sendSms = (data: SendSmsReqVO) => {
    return request.post({ url: '/system/sms-template/send-sms', data })
  }

  return {
    getSmsTemplatePage,
    getSmsTemplate,
    createSmsTemplate,
    updateSmsTemplate,
    deleteSmsTemplate,
    deleteSmsTemplateList,
    exportSmsTemplate,
    sendSms,
  }
}
