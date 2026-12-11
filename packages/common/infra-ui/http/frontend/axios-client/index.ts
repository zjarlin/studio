import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_REQUEST_CLIENT, type RequestClient, type RequestOptions } from '../contract.ts'

/**
 * 页面包可见的请求门面。
 *
 * 传输实现**只**来自 DI 容器的 `HOST_REQUEST_CLIENT` 绑定：宿主在自己的 CompiletimePlugin
 * 里 `root.di.bindInstance(HOST_REQUEST_CLIENT, client)`，页面图元沙箱与截图夹具在
 * 各自的容器里绑同样的键。这里不再保留 `configureHttpClient()` 那套模块级 setter ——
 * 两套入口会让「页面到底拿到哪个 client」有两个真相源，且没有卸载语义。
 *
 * 每次调用都重新解析、不缓存 client：宿主可能在启动后替换传输（重新登录换 apiBase、
 * 预览态换成内存桩），缓存在模块作用域就等于把那一次替换吞掉。
 */
const resolve = (): RequestClient => {
  const client = getServiceOptional(HOST_REQUEST_CLIENT)
  if (!client) {
    throw new Error('[@ui-kit/http] 未装配请求实现：宿主需绑定 HOST_REQUEST_CLIENT 到 DI 容器')
  }
  return client
}

const facade: RequestClient = {
  get: <T = any>(option: RequestOptions) => resolve().get<T>(option),
  post: <T = any>(option: RequestOptions) => resolve().post<T>(option),
  postOriginal: (option: RequestOptions) => resolve().postOriginal(option),
  put: <T = any>(option: RequestOptions) => resolve().put<T>(option),
  delete: <T = any>(option: RequestOptions) => resolve().delete<T>(option),
  download: <T = any>(option: RequestOptions) => resolve().download<T>(option),
  upload: <T = any>(option: RequestOptions) => resolve().upload<T>(option),
  raw: (option: RequestOptions) => resolve().raw(option)
}

export default facade
export type { RequestClient, RequestOptions } from '../contract.ts'
