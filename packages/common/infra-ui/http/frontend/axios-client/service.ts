/**
 * 旧的 axios 实例已经退出。
 *
 * 认证、租户头和 401 刷新只留在 `session-client.mjs`。这个文件保留导出，
 * 避免还指向 `./service` 的类型路径在删除传输实现时直接断掉。
 */
export interface HttpAuthHost {
  getAccessToken: () => string | undefined
  getRefreshToken: () => string | undefined
  setToken: (token: unknown) => void
  removeToken: () => void
  getTenantId: () => string | number | undefined
  getVisitTenantId?: () => string | number | undefined
}

export interface HttpHost {
  auth: HttpAuthHost
  translate?: (key: string) => string
  onSignOut?: () => void
  tenantEnabled?: boolean
}

export const isRelogin = { show: false }

/** 不再建立第二套请求栈。会话客户端由宿主 DI 绑定。 */
export function configureHttp(_next: HttpHost): void {}

export const service = undefined
