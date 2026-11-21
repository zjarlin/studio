import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface OAuth2TokenVO {
  id: number
  accessToken: string
  refreshToken: string
  userId: number
  userType: number
  clientId: string
  createTime: Date
  expiresTime: Date
}

// 查询 token列表

// 删除 token

/**
 * createOAuth2TokenApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createOAuth2TokenApi(transport: SystemTransport) {
  const request = transport

  const getAccessTokenPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/oauth2-token/page', params })
  }

  const deleteAccessToken = (accessToken: string) => {
    return request.delete({ url: '/system/oauth2-token/delete?accessToken=' + accessToken })
  }

  return {
    getAccessTokenPage,
    deleteAccessToken,
  }
}
