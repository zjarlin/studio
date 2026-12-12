import type { Token } from '@zjarlin/cordis-ext/resolver'

/** 宿主会话快照里布局与基础控件会读到的字段。 */
export interface HostSessionState {
  accessToken?: string
  signedOut?: boolean
  roles?: readonly string[]
  permissions?: readonly string[]
  tenantId?: string | number
  visitTenantId?: string | number
  userId?: string | number
}

/**
 * 页面可用的会话端口；独立图元只绑定脱敏的租户快照。
 * `system-auth` 的浏览器实现注册到同一个 {@link HOST_AUTH}。
 */
export interface HostAuthPort {
  getAccessToken: () => string | undefined
  getRefreshToken?: () => string | undefined
  getTenantId: () => string | number | undefined
  getVisitTenantId?: () => string | number | undefined
  /** 切换被访问租户后递增 sessionRevision，页面与缓存据此重建。 */
  setVisitTenantId?: (id: string | number) => void
  hasSession: () => boolean
  sessionRevision: { value: number }
  getSessionState?: () => HostSessionState
}

export const HOST_AUTH: Token<HostAuthPort>

export function safeRedirect(value: unknown, fallback?: string): string
export function sessionFailureOf(error: unknown): boolean
