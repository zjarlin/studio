import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface SocialClientVO {
  id: number
  name: string
  socialType: number
  userType: number
  clientId: string
  clientSecret: string
  agentId: string
  status: number
}

// 查询社交客户端列表

// 查询社交客户端详情

// 新增社交客户端

// 修改社交客户端

// 删除社交客户端

/**
 * createSocialClientApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createSocialClientApi(transport: SystemTransport) {
  const request = transport

  const getSocialClientPage = async (params: SystemPageParam) => {
    return await request.get({ url: `/system/social-client/page`, params })
  }

  const getSocialClient = async (id: number) => {
    return await request.get({ url: `/system/social-client/get?id=` + id })
  }

  const createSocialClient = async (data: SocialClientVO) => {
    return await request.post({ url: `/system/social-client/create`, data })
  }

  const updateSocialClient = async (data: SocialClientVO) => {
    return await request.put({ url: `/system/social-client/update`, data })
  }

  const deleteSocialClient = async (id: number) => {
    return await request.delete({ url: `/system/social-client/delete?id=` + id })
  }

  return {
    getSocialClientPage,
    getSocialClient,
    createSocialClient,
    updateSocialClient,
    deleteSocialClient,
  }
}
