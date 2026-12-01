export const HOST_AUTH = Symbol.for('host:auth')

// 登录回跳只允许应用内的绝对路径。
export function safeRedirect(value, fallback = '/') {
  if (typeof value !== 'string' || !value.startsWith('/') || /[\\\u0000-\u0020]/.test(value)) {
    return fallback
  }
  let decoded
  try {
    decoded = decodeURIComponent(value)
  } catch {
    return fallback
  }
  if (decoded.startsWith('//') || /[\\\u0000-\u0020]/.test(decoded)) {
    return fallback
  }
  const pathname = new URL(decoded, 'https://application.invalid').pathname.replace(/\/+$/, '')
  return pathname === '/login' ? fallback : value
}

// 数据模式只影响业务数据，会话始终要求后端访问令牌。
//
// ## 为什么这里还要判到期时刻（2026-11-30）
//
// 判据原先只有「`signedOut` 不为真 + 令牌字符串非空」，**从不看 `exp`**。于是：
// 令牌过期后用户停在页面上不动（没有请求 → 没有 401 → 拦截器不清会话），
// `hasSession()` 一直是 true，路由守卫与 `App.vue` 的会话监听都不会把人送回登录页；
// 一刷新页面也一样，因为 `signedOut` 从来没写进 localStorage。
//
// 现在两条来源都看，先看存储的 `expiresAt`（登录/续期时由后端 `expiresTime` 写入），
// 没有就现解令牌里的 `exp`（兼容这次改动之前留下、没带 `expiresAt` 的会话）。
// 两边都没有（非 JWT 的替身令牌、测试夹具）时**不判**：那时只能靠 401 兜底，
// 凭空判「过期」会把夹具和嵌入方挡在门外。
//
// `now` 可传是为了用例能钉死时间点，不依赖机器时钟。
export function sessionIsActive(_mode, session, now = Date.now()) {
  if (session.signedOut === true) {
    return false
  }
  if (!(
    session.mode !== 'demo' &&
    typeof session.accessToken === 'string' &&
    session.accessToken.trim().length > 0
  )) {
    return false
  }
  const expiry = sessionExpiry(session)
  return expiry === null || expiry > now
}

// 身份键 = 「我是谁 + 我在看哪个租户的数据」。
// visitTenantId 必须参与比较：跨标签页切换被访问租户后，本页的 KeepAlive 缓存
// 都属于旧租户，必须随 sessionRevision 一起作废，不能只换令牌。
// 缺省值与 `system-auth/session 的 getVisitTenantId()` 保持一致：没写 visitTenantId 就等于登录租户，
// 这样「显式写回同一个租户」不会被误判成一次身份切换。
export function sameSessionIdentity(previous, next) {
  return (
    ['mode', 'signedOut', 'accessToken', 'tenantId', 'userId'].every(
      (key) => previous[key] === next[key]
    ) && (previous.visitTenantId ?? previous.tenantId) === (next.visitTenantId ?? next.tenantId)
  )
}

// 登录响应只有令牌，租户归属由身份接口（`get-permission-info` 的 `user.tenantId`）给出。
// 返回 null 表示不需要写入：后端未启用租户（空值），或会话已经是同一租户。
// 用字符串比较，避免令牌里的数字与 JSON 里的字符串被当成一次身份切换。
export function sessionWithTenant(session, tenantId) {
  const value = tenantId == null ? '' : String(tenantId).trim()
  if (!value) {
    return null
  }
  if (String(session?.tenantId ?? '') === value) {
    return null
  }
  return { ...session, tenantId: value }
}

/**
 * JWT 声明段的惰性解析。**只读不验签**，用途仅限「UI 该不该认为会话还在」。
 *
 * 令牌是外部输入：坏串、非 JWT、非 base64 都只回 null，绝不让解析异常冒到渲染路径上。
 * 真正的权威仍是服务端 —— 验签失败由 401 走原有的清会话分支。
 */
function tokenClaimsOf(token) {
  if (typeof token !== 'string') return null
  const segment = token.split('.')[1]
  if (!segment) return null
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary =
      typeof atob === 'function'
        ? atob(padded)
        : typeof Buffer === 'function'
          ? Buffer.from(padded, 'base64').toString('binary')
          : ''
    if (!binary) return null
    // `atob` 给的是 latin1 字节串；用 TextDecoder 还原 UTF-8，非 ASCII 的昵称之类也不会串。
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    // 环境里没有 TextDecoder（极老的桌面壳）时退回 latin1：JWT 声明段是 ASCII
    // JSON（昵称中文会被转义成 \uXXXX），两种解法的结果逐字相同。
    const text = typeof TextDecoder === 'function'
      ? new TextDecoder().decode(bytes)
      : binary
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

/** 令牌里的到期时刻（epoch 毫秒）；`exp` 缺失或不可解析时回 null。 */
export function tokenExpiry(token) {
  const claims = tokenClaimsOf(token)
  const exp = claims?.exp
  return typeof exp === 'number' && Number.isFinite(exp) && exp > 0 ? exp * 1000 : null
}

/** 令牌签发的登录租户；缺失时回 null（老令牌与非 JWT 替身令牌都走这条）。 */
export function tokenTenantId(token) {
  const claims = tokenClaimsOf(token)
  const value = claims?.tenantId
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isSafeInteger(number) ? number : null
}

/**
 * 会话的到期时刻：存储的 `expiresAt` 优先，其次解令牌的 `exp`。
 *
 * 两个都为 null 表示「无从得知」—— 由 {@link sessionIsActive} 与 401 分支各管一半。
 */
export function sessionExpiry(session) {
  const stored = session?.expiresAt
  const number = typeof stored === 'number' ? stored : Number(stored)
  if (stored !== null && stored !== undefined && stored !== '' && Number.isFinite(number) && number > 0) {
    return number
  }
  return tokenExpiry(session?.accessToken)
}

/** `setTimeout` 的上限（2^31-1 ms ≈ 24.8 天）；更远的到期时刻要分段等待。 */
export const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * 距离会话到期还有多久（毫秒），用于给「到期就回登录页」排一个定时器。
 *
 * 回 null 表示无从得知（见 {@link sessionExpiry}）；已过期返回负数或 0，
 * 由调用方决定立刻处理。超过 {@link MAX_TIMEOUT_MS} 的按上限截断 ——
 * `setTimeout` 对更大的值会静默改成 1ms（浏览器与 Node 都是），那会让每个
 * 30 天令牌都在登录后立刻被判过期。
 */
export function sessionExpiryDelay(session, now = Date.now()) {
  const expiry = sessionExpiry(session)
  if (expiry === null) return null
  const delay = expiry - now
  return delay > MAX_TIMEOUT_MS ? MAX_TIMEOUT_MS : delay
}

/**
 * 「会话租户」与「令牌租户」是否已经不一致。
 *
 * 后端 `buildHttpContextFromTenant` 的判据是**请求头 `tenant-id` 与令牌里的
 * `principal.tenantId` 相等**，不等就回 `403 您无权访问该租户的数据`。而前端把
 * `get-permission-info` 返回的 `user.tenantId`（库里的当前值）写进会话，
 * 一旦令牌是在库里改租户**之前**签发的，会话租户就会与令牌租户分叉，之后
 * **每一个**请求都是 403 —— 这就是 2026-11-30 实测到的那条闭环。
 *
 * 这里用「解令牌 + 比对会话租户」来认这件事，**不判错误文案**：
 * 文案会随实现漂，而租户分叉是协议层事实。老令牌没有 `tenantId` 声明时回 false，
 * 交给调用方按文案兜底。
 */
export function sessionTenantDrifted(credentials) {
  const fromToken = tokenTenantId(credentials?.accessToken)
  if (fromToken === null) return false
  const raw = credentials?.tenantId
  if (raw === null || raw === undefined) return false
  const value = String(raw).trim()
  if (value === '') return false
  return value !== String(fromToken)
}

/**
 * 「这次失败说明会话本身有问题，用户该重新登录」——而不是业务拒绝。
 *
 * 只有两种形状算：
 * - **401**：令牌过期/无效，服务端明说；
 * - **403 + `tenantDrift`**：传输层先续期、再比对会话租户与令牌租户，仍不一致。
 *   这是「令牌签发时的租户已被并库搬走」那类**会话级**越界，续期也救不回来。
 *
 * **普通 403 不算**：`不可导出` / `没有该按钮权限` 这类业务拒绝也是 403，把它们当会话
 * 失效会把人踢回登录页 —— 用户重登一次，仍然做不了那件事，只会更困惑。所以判据必须是
 * 「传输层已判定为租户分叉」（`tenantDrift` 由 `createRequestClient` 打上），
 * 而不是「状态码是 403」。文案也不参与判断：它随实现漂。
 *
 * `error` 是任意抛出物，形状不认识一律回 false（宁可留在原地，也不误踢）。
 */
export function sessionFailureOf(error) {
  if (error === null || typeof error !== 'object') return false
  const failure = error
  if (failure.status === 401 || Number(failure.code) === 401) return true
  return failure.tenantDrift === true
}
