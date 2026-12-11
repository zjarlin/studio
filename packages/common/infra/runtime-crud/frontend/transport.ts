/**
 * 字典传输：给 Avue 用的请求客户端——**全包唯一一处**取 `HOST_REQUEST_CLIENT`。
 *
 * 为什么单独一个文件：源码图元沙箱把本包编进 iframe，那里没有宿主容器。
 * 沙箱在打包时只替换这一个文件（换成固定端点适配器），`install.ts` 一行不用改。
 *
 * 每次调用都重新解析、不缓存：宿主重新登录换 `apiBase` 后，这个 adapter 必须跟着换。
 */
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'

export function requireRequestClient(): RequestClient {
  const client = getServiceOptional<RequestClient>(HOST_REQUEST_CLIENT)
  if (!client) {
    throw new Error('[@zjarlin/runtime-crud-ui] 未装配请求实现：宿主需绑定 HOST_REQUEST_CLIENT')
  }
  return client
}
