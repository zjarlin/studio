/**
 * 宿主认证端口的稳定契约。
 *
 * 放在 `ui-ports`（基础设施）而不是 `system-auth`（功能包）：布局、菜单、DevTools
 * 与插件市场都只消费「当前有没有会话、是谁」这几个事实，不应把整个认证功能包
 * 当成编译期依赖。`system-auth` 用 `@Single(HOST_AUTH)` 提供实现，端口缺席时
 * 消费方拿到 no-session 兜底 —— 这正是最小宿主能装得下的原因。
 */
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

/**
 * 「这次失败说明会话本身有问题，用户该重新登录」——而不是业务拒绝。
 *
 * 只有两种形状算：
 * - **401**：令牌过期/无效，服务端明说；
 * - **403 + `tenantDrift`**：传输层先续期、再比对会话租户与令牌租户，仍不一致。
 *
 * **普通 403 不算**：`不可导出` / 没有该按钮权限这类业务拒绝也是 403，
 * 把它们当会话失效会把人踢回登录页。判据必须是传输层打上的 `tenantDrift`，
 * 不是状态码，也不读文案。形状不认识一律回 false。
 */
export function sessionFailureOf(error) {
  if (error === null || typeof error !== 'object') return false
  const failure = error
  if (failure.status === 401 || Number(failure.code) === 401) return true
  return failure.tenantDrift === true
}
