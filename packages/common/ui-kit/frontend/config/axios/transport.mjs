import { parseRequest } from '../../features/system-demo/model.mjs'
// 租户头名从平台线协议取，不在这里写字面量：入站侧（`system-auth` 的 `parseTenantHeaders`）
// 读的是同一个符号。两边各写一遍的症状是**所有人静默落到默认租户** —— 请求 200，
// 查到的却是别的租户的数据，两边的测试还各写一份字面量、互相通过。
import {
  isSuccessCode,
  TENANT_HEADER,
  VISIT_TENANT_HEADER
} from '@zjarlin/platform-http-contract/shared'
import { sessionTenantDrifted } from '@zjarlin/system-auth/shared'
import {
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers
} from '@zjarlin/json-kit/shared'

export function createRequestClient({
  mode,
  apiBase,
  session,
  demo,
  refreshSession,
  /**
   * 「请求被租户边界挡下」时先自愈再重放的判据。
   *
   * 缺省是**解令牌判租户分叉**（`sessionTenantDrifted`）：请求头 `tenant-id` 与令牌里的
   * `tenantId` 不等，就一定会被后端回 `403 您无权访问该租户的数据`。不判错误文案，
   * 因为文案会随实现漂，而「两个租户号不等」是协议层事实。
   *
   * 可以注入替换是为了让用例能造一个**不解析 JWT** 的分叉场景（也便于宿主换成
   * 别的判据），正常装配不需要传。
   */
  tenantDrifted = (credentials) => sessionTenantDrifted(credentials),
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
        // 保真序列化：事件阈值的 19 位整数原文由解析旁表承载，普通 `JSON.stringify`
        // 会把 `9007199254740993` 写成相邻 double。普通请求的字节输出不变。
        body = stringifyJsonPreservingIntegers(options.data)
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
      // 403 也可能是「会话租户与令牌租户分叉」：后端一律回 `403 您无权访问该租户的数据`。
      // 判定与 401 同一处置 —— 续期一次（服务端按库里的当前租户重新签发），
      // 新令牌的 `tenantId` 会把会话租户带回正确值，然后原样重放。
      //
      // 续期成功后还要再用**新的会话**判一次分叉：刷新接口是匿名端点，会话租户与令牌
      // 租户都仍可能是旧值，此时重放一次照样 403。判定为「已知是分叉但没救回来」时
      // 不打重放，直接抛给策略层（那里会清会话 → 回登录页），否则就是每页两条同样的
      // 红条 + 一次白跑的往返。两个会话快照用 `sessionTenantDrifted` 同一判据比较。
      if (response.status === 403 && !retried && tenantDrifted(credentials)) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          const next = session()
          if (!tenantDrifted(next)) {
            return request(method, options, kind, true)
          }
          throw Object.assign(new Error(`API 请求失败（HTTP ${response.status}）。`), {
            status: response.status,
            tenantDrift: true
          })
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
    const text = await response.text()
    // 保真解析：响应里的数字仍是 `number`，超过安全整数的原文记进旁表。
    // 页面快照再经保真序列化回写，才能把 19 位事件阈值原样带回后端。
    // 空正文保持 `response.json()` 的报错行为（204 已在上面单独处理），
    // 不能把协议层的空响应静默当成 `null` 数据。
    const payload = text.length === 0 ? JSON.parse(text) : parseJsonPreservingIntegers(text)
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
      // 与上面 HTTP 403 同一条：业务信封里的 403 也可能是租户分叉。先续期，换到
      // 「按库里当前租户签发」的新令牌再重放；续期没换到新会话时抛带 `tenantDrift`
      // 的错（策略层据此清会话），换到了才重放 —— 同上，避免每页两条同样的红条。
      if (Number(payload.code) === 403 && !retried && tenantDrifted(credentials)) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          const next = session()
          if (!tenantDrifted(next)) {
            return request(method, options, kind, true)
          }
          throw Object.assign(
            new Error(payload.msg || payload.message || `API 业务错误：${payload.code}`),
            { code: payload.code, tenantDrift: true }
          )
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
