import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface MailAccountVO {
  id: number
  mail: string
  username: string
  password: string
  host: string
  port: number
  sslEnable: boolean
  starttlsEnable: boolean
}

// 查询邮箱账号列表

// 查询邮箱账号详情

// 新增邮箱账号

// 修改邮箱账号

// 删除邮箱账号

// 批量删除邮箱账号

// 获得邮箱账号精简列表

/**
 * createMailAccountApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createMailAccountApi(transport: SystemTransport) {
  const request = transport

  const getMailAccountPage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/mail-account/page', params })
  }

  const getMailAccount = async (id: number) => {
    return await request.get({ url: '/system/mail-account/get?id=' + id })
  }

  const createMailAccount = async (data: MailAccountVO) => {
    return await request.post({ url: '/system/mail-account/create', data })
  }

  const updateMailAccount = async (data: MailAccountVO) => {
    return await request.put({ url: '/system/mail-account/update', data })
  }

  const deleteMailAccount = async (id: number) => {
    return await request.delete({ url: '/system/mail-account/delete?id=' + id })
  }

  const deleteMailAccountList = async (ids: number[]) => {
    return await request.delete({ url: '/system/mail-account/delete-list', params: { ids: ids.join(',') } })
  }

  const getSimpleMailAccountList = async () => {
    return request.get({ url: '/system/mail-account/simple-list' })
  }

  return {
    getMailAccountPage,
    getMailAccount,
    createMailAccount,
    updateMailAccount,
    deleteMailAccount,
    deleteMailAccountList,
    getSimpleMailAccountList,
  }
}
