import { service } from './service'
import { config } from './config'
import type { RequestClient, RequestOptions } from './types'

const { default_headers } = config

const request = (option: any) => {
  const { headersType, headers, ...otherOption } = option
  return service({
    ...otherOption,
    headers: {
      'Content-Type': headersType || default_headers,
      ...headers
    }
  })
}

/**
 * 内置 axios 实现：返回值已剥离 axios 包装，与历史 `@/config/axios` 行为一致。
 */
export const axiosClient: RequestClient = {
  get: async <T = any>(option: RequestOptions) =>
    (await request({ method: 'GET', ...option })).data as T,
  post: async <T = any>(option: RequestOptions) =>
    (await request({ method: 'POST', ...option })).data as T,
  postOriginal: async (option: RequestOptions) => request({ method: 'POST', ...option }),
  delete: async <T = any>(option: RequestOptions) =>
    (await request({ method: 'DELETE', ...option })).data as T,
  put: async <T = any>(option: RequestOptions) =>
    (await request({ method: 'PUT', ...option })).data as T,
  download: async <T = any>(option: RequestOptions) =>
    request({ method: 'GET', responseType: 'blob', ...option }) as unknown as Promise<T>,
  upload: async <T = any>(option: RequestOptions) => {
    option.headersType = 'multipart/form-data'
    return (await request({ method: 'POST', ...option })) as unknown as Promise<T>
  }
}

/**
 * 宿主可替换的请求实现。
 *
 * 页面包统一 `import request from '@ui-kit/http'`；宿主若已有自己的传输层
 * （例如水处理宿主的 fetch 传输、桌面端 IPC 桥），在启动时用 `configureHttpClient`
 * 注入，避免为了复用页面包而在壳里再装一套 axios。
 */
let injected: RequestClient | undefined

export function configureHttpClient(client: RequestClient | undefined): void {
  injected = client
}

const resolve = (): RequestClient => injected ?? axiosClient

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

export { service, config }
export { configureHttp, isRelogin, type HttpHost, type HttpAuthHost } from './service'
export type { RequestClient, RequestOptions } from './types'
