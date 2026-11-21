import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_REQUEST_CLIENT: Token<RequestClient> = Symbol.for('zjarlin.http.client')
/** Cordis 上沿用的服务名，与容器键的历史名称不同。 */
export const HOST_REQUEST_CLIENT_NAME = 'host:request'

/** 页面包使用的 HTTP 请求选项；与宿主 `@/config/axios` 的调用约定一致。 */
export interface RequestOptions {
  url: string
  params?: Record<string, unknown> | object
  data?: unknown
  /** 与 fetch 的 HeadersInit 对齐，宿主 axios / fetch 两种传输都能直接接收。 */
  headers?: HeadersInit
  headersType?: string
  responseType?: string
  method?: string
  mode?: 'api' | 'demo'
  signal?: AbortSignal
  timeout?: number
  [key: string]: unknown
}

/** 页面包可见的请求门面。 */
export interface RequestClient {
  get<T = any>(options: RequestOptions): Promise<T>
  post<T = any>(options: RequestOptions): Promise<T>
  postOriginal(options: RequestOptions): Promise<unknown>
  put<T = any>(options: RequestOptions): Promise<T>
  delete<T = any>(options: RequestOptions): Promise<T>
  download<T = any>(options: RequestOptions): Promise<T>
  upload<T = any>(options: RequestOptions): Promise<T>
}
