import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface SmsChannelVO {
  id: number
  code: string
  status: number
  signature: string
  remark: string
  apiKey: string
  apiSecret: string
  callbackUrl: string
  createTime: Date
}

// 查询短信渠道列表

// 获得短信渠道精简列表

// 查询短信渠道详情

// 新增短信渠道

// 修改短信渠道

// 删除短信渠道

// 批量删除短信渠道

/**
 * createSmsChannelApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createSmsChannelApi(transport: SystemTransport) {
  const request = transport

  const getSmsChannelPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/sms-channel/page', params })
  }

  function getSimpleSmsChannelList() {
    return request.get({ url: '/system/sms-channel/simple-list' })
  }

  const getSmsChannel = (id: number) => {
    return request.get({ url: '/system/sms-channel/get?id=' + id })
  }

  const createSmsChannel = (data: SmsChannelVO) => {
    return request.post({ url: '/system/sms-channel/create', data })
  }

  const updateSmsChannel = (data: SmsChannelVO) => {
    return request.put({ url: '/system/sms-channel/update', data })
  }

  const deleteSmsChannel = (id: number) => {
    return request.delete({ url: '/system/sms-channel/delete?id=' + id })
  }

  const deleteSmsChannelList = (ids: number[]) => {
    return request.delete({ url: '/system/sms-channel/delete-list', params: { ids: ids.join(',') } })
  }

  return {
    getSmsChannelPage,
    getSimpleSmsChannelList,
    getSmsChannel,
    createSmsChannel,
    updateSmsChannel,
    deleteSmsChannel,
    deleteSmsChannelList,
  }
}
