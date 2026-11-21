import type { Token } from '@zjarlin/cordis-ext/resolver'

/** 页面可用的会话端口；独立图元只绑定脱敏的租户快照。 */
export interface HostAuthPort {
  getAccessToken: () => string | undefined
  getRefreshToken?: () => string | undefined
  getTenantId: () => string | number | undefined
  getVisitTenantId?: () => string | number | undefined
  /** 切换被访问租户后递增 sessionRevision，页面与缓存据此重建。 */
  setVisitTenantId?: (id: string | number) => void
  hasSession: () => boolean
  sessionRevision: { value: number }
  getSessionState?: () => { userId?: number | string; roles?: string[]; permissions?: string[] }
}

export const HOST_AUTH: Token<HostAuthPort>

export function safeRedirect(value: unknown, fallback?: string): string
export function sameSessionIdentity(previous: object, next: object): boolean
export function sessionIsActive(
  mode: string,
  session: {
    signedOut?: boolean
    mode?: string
    accessToken?: string
  }
): boolean

/** 补齐会话租户；空值或同租户返回 null（表示不需要写入）。 */
export function sessionWithTenant<T extends object>(
  session: T,
  tenantId: string | number | null | undefined
): (T & { tenantId: string }) | null
