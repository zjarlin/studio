// 只允许应用内的绝对路径，防止登录回跳成为开放重定向。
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
export function sessionIsActive(_mode, session) {
  if (session.signedOut === true) {
    return false
  }
  return (
    session.mode !== 'demo' &&
    typeof session.accessToken === 'string' &&
    session.accessToken.trim().length > 0
  )
}

// 身份键 = 「我是谁 + 我在看哪个租户的数据」。
// visitTenantId 必须参与比较：跨标签页切换被访问租户后，本页的 KeepAlive 缓存
// 都属于旧租户，必须随 sessionRevision 一起作废，不能只换令牌。
// 缺省值与 `utils/auth.getVisitTenantId()` 保持一致：没写 visitTenantId 就等于登录租户，
// 这样「显式写回同一个租户」不会被误判成一次身份切换。
export function sameSessionIdentity(previous, next) {
  return (
    ['mode', 'signedOut', 'accessToken', 'tenantId', 'userId'].every(
      (key) => previous[key] === next[key]
    ) && (previous.visitTenantId ?? previous.tenantId) === (next.visitTenantId ?? next.tenantId)
  )
}
