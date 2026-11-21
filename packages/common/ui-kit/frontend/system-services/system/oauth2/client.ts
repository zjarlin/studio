import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface OAuth2ClientVO {
  id: number
  clientId: string
  secret: string
  name: string
  logo: string
  description: string
  status: number
  accessTokenValiditySeconds: number
  refreshTokenValiditySeconds: number
  redirectUris: string[]
  autoApprove: boolean
  authorizedGrantTypes: string[]
  scopes: string[]
  authorities: string[]
  resourceIds: string[]
  additionalInformation: string
  isAdditionalInformationJson: boolean
  createTime: Date
}

// 查询 OAuth2 客户端的列表

// 查询 OAuth2 客户端的详情

// 新增 OAuth2 客户端

// 修改 OAuth2 客户端

// 删除 OAuth2

// 批量删除 OAuth2 客户端

/**
 * createOAuth2ClientApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createOAuth2ClientApi(transport: SystemTransport) {
  const request = transport

  const getOAuth2ClientPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/oauth2-client/page', params })
  }

  const getOAuth2Client = (id: number) => {
    return request.get({ url: '/system/oauth2-client/get?id=' + id })
  }

  const createOAuth2Client = (data: OAuth2ClientVO) => {
    return request.post({ url: '/system/oauth2-client/create', data })
  }

  const updateOAuth2Client = (data: OAuth2ClientVO) => {
    return request.put({ url: '/system/oauth2-client/update', data })
  }

  const deleteOAuth2Client = (id: number) => {
    return request.delete({ url: '/system/oauth2-client/delete?id=' + id })
  }

  const deleteOAuth2ClientList = (ids: number[]) => {
    return request.delete({ url: '/system/oauth2-client/delete-list', params: { ids: ids.join(',') } })
  }

  return {
    getOAuth2ClientPage,
    getOAuth2Client,
    createOAuth2Client,
    updateOAuth2Client,
    deleteOAuth2Client,
    deleteOAuth2ClientList,
  }
}
