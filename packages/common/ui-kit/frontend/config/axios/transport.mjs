import { parseRequest } from '../../features/system-demo/model.mjs'
// 租户头名从平台线协议取，不在这里写字面量：入站侧（`system-auth` 的 `parseTenantHeaders`）
// 读的是同一个符号。两边各写一遍的症状是**所有人静默落到默认租户** —— 请求 200，
// 查到的却是别的租户的数据，两边的测试还各写一份字面量、互相通过。
import {
  isSuccessCode,
  TENANT_HEADER,
  VISIT_TENANT_HEADER
} from '@zjarlin/platform-http/shared'

export function createRequestClient({
  mode,
  apiBase,
  session,
  demo,
  refreshSession,
  fetcher = globalThis.fetch
}) {
  if (!['demo', 'api'].includes(mode)) {
    throw new Error('dataMode 必须为 demo 或 api。')
  }
  // 无感刷新令牌：并发 401 只触发一次刷新，其余请求等待同一 Promise。
  let refreshing
  const refreshOnce = () => {
    if (!refreshSession) {
      return Promise.resolve(false)
    }
    if (!refreshing) {
      refreshing = Promise.resolve()
        .then(() => refreshSession())
        .then((value) => value !== false)
        .catch(() => false)
        .finally(() => {
          refreshing = undefined
        })
    }
    return refreshing
  }
  const request = async (method, options, kind = 'json', retried = false) => {
    const { path, params } = parseRequest(options)
    const accountPath = path.replace(/^\/+/, '')
    // 业务演示模式也必须通过现有后端验证账号、权限和个人资料。
    const requiresApi =
      options.mode === 'api' ||
      accountPath.startsWith('system/auth/') ||
      accountPath.startsWith('system/menu/metadata/') ||
      accountPath.startsWith('system/captcha/') ||
      accountPath.startsWith('system/user/profile/')
    if (mode === 'demo' && !requiresApi) {
      const result = await demo.request(method, options)
      return kind === 'upload' ? { code: 0, data: result } : result
    }
    if (!apiBase) {
      throw new Error('API 模式需要配置 apiBase。')
    }
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value == null || value === '') {
        continue
      }
      const values = Array.isArray(value) ? value : [value]
      values.forEach((item) => query.append(key, String(item)))
    }
    const suffix = query.toString()
    const url = `${apiBase.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}${suffix ? `?${suffix}` : ''}`
    const credentials = session()
    const headers = new Headers(options.headers)
    if (credentials.accessToken) {
      headers.set('Authorization', `Bearer ${credentials.accessToken}`)
    }
    if (credentials.tenantId != null && credentials.tenantId !== '') {
      headers.set(TENANT_HEADER, String(credentials.tenantId))
    }
    // 被访问租户：租户是唯一的数据隔离维度。缺省为会话租户，
    // 有切换器时由 `TenantSelect` 写入 session（后端按权限校验，超管才能跨）。
    const visitTenantId = credentials.visitTenantId ?? credentials.tenantId
    if (visitTenantId != null && visitTenantId !== '') {
      headers.set(VISIT_TENANT_HEADER, String(visitTenantId))
    }
    let body
    if (!['GET', 'HEAD'].includes(method) && options.data != null) {
      if (options.data instanceof FormData) {
        body = options.data
        headers.delete('Content-Type')
      } else {
        body = JSON.stringify(options.data)
        headers.set('Content-Type', 'application/json')
      }
    }
    const response = await fetcher(url, { method, headers, body, signal: options.signal })
    if (!response.ok) {
      // 访问令牌过期时先尝试刷新并原样重放；刷新失败或已重试过才抛出。
      if (response.status === 401 && !retried) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          return request(method, options, kind, true)
        }
      }
      throw Object.assign(new Error(`API 请求失败（HTTP ${response.status}）。`), {
        status: response.status
      })
    }
    if (response.status === 204) {
      return kind === 'upload' ? { code: 0, data: null } : null
    }
    const contentType = response.headers.get('content-type') || ''
    if (kind === 'download' && !contentType.includes('json')) {
      return response.blob()
    }
    const payload = await response.json()
    if (kind === 'original') {
      return payload
    }
    if (!payload || typeof payload !== 'object' || !Object.hasOwn(payload, 'code')) {
      throw new Error('API 响应缺少业务状态码 code。')
    }
    if (!isSuccessCode(payload.code)) {
      if (Number(payload.code) === 401 && !retried) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          return request(method, options, kind, true)
        }
      }
      throw Object.assign(
        new Error(payload.msg || payload.message || `API 业务错误：${payload.code}`),
        { code: payload.code }
      )
    }
    if (kind === 'download') {
      throw new Error('API 未返回可下载的文件。')
    }
    return kind === 'upload' ? payload : payload.data
  }
  return {
    get: (options) => request('GET', options),
    post: (options) => request('POST', options),
    postOriginal: (options) => request('POST', options, 'original'),
    put: (options) => request('PUT', options),
    delete: (options) => request('DELETE', options),
    download: (options) => request('GET', options, 'download'),
    upload: (options) => request('POST', options, 'upload')
  }
}
