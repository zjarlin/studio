import { parseRequest } from '../../features/system-demo/model.mjs'

export function createRequestClient({ mode, apiBase, session, demo, fetcher = globalThis.fetch }) {
  if (!['demo', 'api'].includes(mode)) {
    throw new Error('dataMode 必须为 demo 或 api。')
  }
  const request = async (method, options, kind = 'json') => {
    const { path, params } = parseRequest(options)
    const accountPath = path.replace(/^\/+/, '')
    // 业务演示模式也必须通过现有后端验证账号、权限和个人资料。
    const requiresApi =
      options.mode === 'api' ||
      accountPath.startsWith('system/auth/') ||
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
      headers.set('tenant-id', String(credentials.tenantId))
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
    if (!payload || typeof payload !== 'object' || !Object.hasOwn(payload, 'code')) {
      throw new Error('API 响应缺少业务状态码 code。')
    }
    if (![0, '0'].includes(payload.code)) {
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
    put: (options) => request('PUT', options),
    delete: (options) => request('DELETE', options),
    download: (options) => request('GET', options, 'download'),
    upload: (options) => request('POST', options, 'upload')
  }
}
