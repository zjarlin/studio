import type { Token } from '@zjarlin/cordis-ext/frontend'

/** 当前宿主的请求客户端。功能包通过容器取得，不捕获其他宿主配置的全局门面。 */
export const HOST_REQUEST_CLIENT = Symbol.for('zjarlin.http.client') as Token<RequestClient>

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
