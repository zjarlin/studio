import type { RequestClient, RequestOptions } from '@zjarlin/http/contract'

function queryOf(params: RequestOptions['params']): string {
  if (!params || typeof params !== 'object') return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

function messageOf(body: unknown, status: number, url: string): string {
  if (body && typeof body === 'object') {
    if ('msg' in body && typeof body.msg === 'string' && body.msg) return body.msg
    if ('message' in body && typeof body.message === 'string' && body.message) return body.message
  }
  if (typeof body === 'string' && body) return body
  return `请求失败（HTTP ${status}，${url}）`
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function send(method: string, options: RequestOptions): Promise<{ response: Response; body: unknown }> {
  const url = `${options.url}${queryOf(options.params)}`
  const headers = new Headers(options.headers as HeadersInit | undefined)
  let body: BodyInit | undefined
  if (options.data !== undefined) {
    if (options.data instanceof FormData || options.data instanceof Blob || typeof options.data === 'string') {
      body = options.data as BodyInit
    } else {
      headers.set('Content-Type', 'application/json')
      body = JSON.stringify(options.data)
    }
  }
  const response = await fetch(url, { method, headers, body, signal: options.signal })
  const parsed = response.status === 204 ? undefined : await parseBody(response)
  if (!response.ok) {
    const error = Error(messageOf(parsed, response.status, url))
    throw Object.assign(error, { status: response.status })
  }
  return { response, body: parsed === undefined ? true : parsed }
}

/**
 * 壳自己的 `EDEN_CLIENT` 实现：同源 `fetch`，错误体沿用 `{ code, msg }`。
 * runtime-crud-ui 只通过这个端口发请求，页面与控制器不关心传输形态。
 */
export function createRequestClient(): RequestClient {
  const call = async <T>(method: string, options: RequestOptions): Promise<T> =>
    (await send(method, options)).body as T
  return {
    get: <T = any>(options: RequestOptions) => call<T>('GET', options),
    post: <T = any>(options: RequestOptions) => call<T>('POST', options),
    postOriginal: <T = any>(options: RequestOptions) => call<T>('POST', options),
    put: <T = any>(options: RequestOptions) => call<T>('PUT', options),
    delete: <T = any>(options: RequestOptions) => call<T>('DELETE', options),
    download: <T = any>(options: RequestOptions) => call<T>('GET', options),
    upload: <T = any>(options: RequestOptions) => call<T>('POST', options),
    raw: options => send(options.method ?? 'GET', options).then(({ response }) => response),
  }
}
