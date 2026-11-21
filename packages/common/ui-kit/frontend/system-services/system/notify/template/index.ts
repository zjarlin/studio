import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface NotifyTemplateVO {
  id?: number
  name: string
  nickname: string
  code: string
  content: string
  type?: number
  params: string
  status: number
  remark: string
}

export interface NotifySendReqVO {
  userId: number | null
  templateCode: string
  templateParams: Map<String, Object>
}

// 查询站内信模板列表

// 查询站内信模板详情

// 新增站内信模板

// 修改站内信模板

// 删除站内信模板

// 批量删除站内信模板

// 发送站内信

/**
 * createNotifyTemplateApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createNotifyTemplateApi(transport: SystemTransport) {
  const request = transport

  const getNotifyTemplatePage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/notify-template/page', params })
  }

  const getNotifyTemplate = async (id: number) => {
    return await request.get({ url: '/system/notify-template/get?id=' + id })
  }

  const createNotifyTemplate = async (data: NotifyTemplateVO) => {
    return await request.post({ url: '/system/notify-template/create', data })
  }

  const updateNotifyTemplate = async (data: NotifyTemplateVO) => {
    return await request.put({ url: '/system/notify-template/update', data })
  }

  const deleteNotifyTemplate = async (id: number) => {
    return await request.delete({ url: '/system/notify-template/delete?id=' + id })
  }

  const deleteNotifyTemplateList = async (ids: number[]) => {
    return await request.delete({ url: '/system/notify-template/delete-list', params: { ids: ids.join(',') } })
  }

  const sendNotify = (data: NotifySendReqVO) => {
    return request.post({ url: '/system/notify-template/send-notify', data })
  }

  return {
    getNotifyTemplatePage,
    getNotifyTemplate,
    createNotifyTemplate,
    updateNotifyTemplate,
    deleteNotifyTemplate,
    deleteNotifyTemplateList,
    sendNotify,
  }
}
