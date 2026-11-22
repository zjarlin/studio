import type { SystemTransport } from '../../transport.ts'

// 社交绑定，使用 code 授权码

// 取消社交绑定

// 社交授权的跳转

/**
 * createUserSocialApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createUserSocialApi(transport: SystemTransport) {
  const request = transport

  const socialBind = (type: number, code: string, state: string) => {
    return request.post({
      url: '/system/social-user/bind',
      data: {
        type,
        code,
        state
      }
    })
  }

  const socialUnbind = (type: number, openid: string) => {
    return request.delete({
      url: '/system/social-user/unbind',
      data: {
        type,
        openid
      }
    })
  }

  const socialAuthRedirect = (type: number, redirectUri: string) => {
    return request.get({
      url: '/system/auth/social-auth-redirect?type=' + type + '&redirectUri=' + redirectUri
    })
  }

  return {
    socialBind,
    socialUnbind,
    socialAuthRedirect,
  }
}
