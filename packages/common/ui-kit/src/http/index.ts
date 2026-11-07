import { service } from './service'
import { config } from './config'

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

/** 管理端 HTTP 门面：返回值已剥离 axios 包装，与历史 `@/config/axios` 行为一致。 */
export default {
  get: async <T = any>(option: any) => (await request({ method: 'GET', ...option })).data as T,
  post: async <T = any>(option: any) => (await request({ method: 'POST', ...option })).data as T,
  postOriginal: async (option: any) => request({ method: 'POST', ...option }),
  delete: async <T = any>(option: any) => (await request({ method: 'DELETE', ...option })).data as T,
  put: async <T = any>(option: any) => (await request({ method: 'PUT', ...option })).data as T,
  download: async <T = any>(option: any) =>
    request({ method: 'GET', responseType: 'blob', ...option }) as unknown as Promise<T>,
  upload: async <T = any>(option: any) => {
    option.headersType = 'multipart/form-data'
    return (await request({ method: 'POST', ...option })) as unknown as Promise<T>
  }
}

export { service, config }
export { configureHttp, isRelogin, type HttpHost, type HttpAuthHost } from './service'
