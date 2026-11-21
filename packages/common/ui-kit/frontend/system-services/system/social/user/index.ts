import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface SocialUserVO {
  id: number
  type: number
  openid: string
  token: string
  rawTokenInfo: string
  nickname: string
  avatar: string
  rawUserInfo: string
  code: string
  state: string
}

// 查询社交用户列表

// 查询社交用户详情

/**
 * createSocialUserApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createSocialUserApi(transport: SystemTransport) {
  const request = transport

  const getSocialUserPage = async (params: SystemPageParam) => {
    return await request.get({ url: `/system/social-user/page`, params })
  }

  const getSocialUser = async (id: number) => {
    return await request.get({ url: `/system/social-user/get?id=` + id })
  }

  return {
    getSocialUserPage,
    getSocialUser,
  }
}
