import { requireRequestClient } from './transport.ts'

/**
 * Avue 字典请求需要的调用形状。
 *
 * 不引入 axios 包：真正的会话、租户头和 401 刷新仍走宿主请求端口。
 * 这里只把 Avue 的 config 翻译成 `EDEN_CLIENT` 的一次调用。
 */
export interface AvueRequestConfig {
  url?: string
  method?: string
  params?: Record<string, unknown>
  data?: unknown
  signal?: AbortSignal
}

export interface AvueResponse {
  data: unknown
  status: number
  statusText: string
  headers: Record<string, string>
  config: AvueRequestConfig
}

export interface AvueHttpClient {
  (config: AvueRequestConfig): Promise<AvueResponse>
  CancelToken: {
    source: () => { token: object; cancel: () => void }
  }
  isCancel: (value: unknown) => boolean
}

export function createAvueHttpClient(): AvueHttpClient {
  const client = (async (config: AvueRequestConfig): Promise<AvueResponse> => {
    const method = (config.method || 'get').toLowerCase()
    if (method !== 'get' && method !== 'post' && method !== 'put' && method !== 'delete') {
      throw new Error(`Unsupported dictionary method: ${method}`)
    }
    const request = requireRequestClient()
    const data = await request[method]({
      url: config.url || '',
      params: config.params,
      data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      mode: 'api',
      signal: config.signal,
    })
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  }) as AvueHttpClient
  client.CancelToken = {
    source: () => ({ token: {}, cancel() {} }),
  }
  client.isCancel = () => false
  return client
}
