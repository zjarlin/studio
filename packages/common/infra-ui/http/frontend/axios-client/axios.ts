// 管理端 axios 实现（含认证/租户/401 刷新，由 configureHttp 注入宿主能力）。
// 这是唯一会引入 axios + qs 的入口；不装 axios 的宿主只 import '@ui-kit/http' 即可。
import { service } from './service'
import { config } from './config'
import type { RequestClient, RequestOptions } from '../contract.ts'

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
  },
  // 兼容侧只保留端口形状：真正带刷新状态机的实现是 `transport.mjs`。
  raw: async (option: RequestOptions) =>
    request({ method: option.method ?? 'GET', ...option }) as unknown as Promise<Response>
}


export default axiosClient

export { service, config }
export { configureHttp, isRelogin, type HttpHost, type HttpAuthHost } from './service'
