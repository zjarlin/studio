// 端口与纯判据的唯一声明在 `@zjarlin/ui-ports/shared/auth`；本文件只保留
// `system-auth` 自己的会话生命周期函数，并再导出租约以兼容既有 import。
export { HOST_AUTH, safeRedirect, sessionFailureOf } from '@zjarlin/ui-ports/shared/auth'
export type { HostAuthPort, HostSessionState } from '@zjarlin/ui-ports/shared/auth'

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

/** 补齐会话租户；空值或同租户返回 null（表示不需要写入）。 */
export function sessionWithTenant<T extends object>(
  session: T,
  tenantId: string | number | null | undefined
): (T & { tenantId: string }) | null
