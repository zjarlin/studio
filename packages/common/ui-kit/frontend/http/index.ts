import type { RequestClient, RequestOptions } from '../../shared/http.ts'

/**
 * 页面包可见的请求门面。
 *
 * 页面包统一 `import request from '@ui-kit/http'`；宿主在启动时用 `configureHttpClient`
 * 注入自己的传输层（iot 用 axios 实现 `@ui-kit/http/axios`，水处理用 fetch）。
 * 这个入口不 import axios/qs：没有装 axios 的宿主也能复用页面包。
 */
let injected: RequestClient | undefined

export function configureHttpClient(client: RequestClient | undefined): void {
  injected = client
}

/** 未注入任何客户端时抛错，避免静默失败。 */
const resolve = (): RequestClient => {
  if (injected) return injected
  throw new Error('[@ui-kit/http] 未注入请求实现：宿主需先调用 configureHttpClient()')
}

const facade: RequestClient = {
  get: <T = any>(option: RequestOptions) => resolve().get<T>(option),
  post: <T = any>(option: RequestOptions) => resolve().post<T>(option),
  postOriginal: (option: RequestOptions) => resolve().postOriginal(option),
  put: <T = any>(option: RequestOptions) => resolve().put<T>(option),
  delete: <T = any>(option: RequestOptions) => resolve().delete<T>(option),
  download: <T = any>(option: RequestOptions) => resolve().download<T>(option),
  upload: <T = any>(option: RequestOptions) => resolve().upload<T>(option)
}

export default facade
export type { RequestClient, RequestOptions } from '../../shared/http.ts'
