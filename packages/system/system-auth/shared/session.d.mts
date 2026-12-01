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
/**
 * 会话是否仍然有效：有令牌**且**没到期。
 *
 * `now` 只是给用例钉死时间点用的，正常调用不传。到期时刻取 `expiresAt`（登录/续期
 * 落下来的 `expiresTime`），没有就现解令牌里的 `exp`；两者都没有时**不判过期**
 * （非 JWT 的替身令牌只能靠服务端 401 兜底）。
 */
export function sessionIsActive(
  mode: string,
  session: {
    signedOut?: boolean
    mode?: string
    accessToken?: string
    expiresAt?: string | number
  },
  now?: number
): boolean

/** 会话到期时刻（epoch 毫秒）；存储值优先，其次令牌 `exp`；无从得知回 null。 */
export function sessionExpiry(session: {
  accessToken?: string
  expiresAt?: string | number
} | null | undefined): number | null

/**
 * 距离到期还有多少毫秒。
 *
 * 已过期返回 0 或负数；超过 `setTimeout` 上限（{@link MAX_TIMEOUT_MS}）按上限截断；
 * 无从得知返回 null。
 */
export function sessionExpiryDelay(
  session: { accessToken?: string; expiresAt?: string | number } | null | undefined,
  now?: number
): number | null

/** `setTimeout` 的上限（2^31-1 ms）；更远的到期时刻要分段等待。 */
export const MAX_TIMEOUT_MS: number

/** 令牌里的到期时刻（epoch 毫秒）；非 JWT / 缺 `exp` 回 null。 */
export function tokenExpiry(token: string | null | undefined): number | null

/** 令牌里签发的登录租户；非 JWT / 缺 `tenantId` 回 null。 */
export function tokenTenantId(token: string | null | undefined): number | null

/**
 * 「会话租户」与「令牌租户」是否已分叉（后端会因此对所有请求回
 * `403 您无权访问该租户的数据`）。任一侧缺失时回 false。
 */
export function sessionTenantDrifted(
  credentials: { accessToken?: string; tenantId?: string | number | null } | null | undefined
): boolean

/**
 * 「这次失败说明会话本身有问题，用户该重新登录」——而不是业务拒绝。
 *
 * 只认**401**，以及**403 + `tenantDrift`**（传输层续期后仍判定会话租户与令牌租户分叉）。
 * 普通业务 403（`不可导出` / 没有某按钮权限）刻意不算：把它当会话失效会把人踢回登录页，
 * 而重登一次那件事照样做不了。
 */
export function sessionFailureOf(error: unknown): boolean

/** 补齐会话租户；空值或同租户返回 null（表示不需要写入）。 */
export function sessionWithTenant<T extends object>(
  session: T,
  tenantId: string | number | null | undefined
): (T & { tenantId: string }) | null
