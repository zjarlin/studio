import type { App } from 'vue'
import Avue from '@smallwei/avue'
import axios from 'axios'
import Sortable from 'sortablejs'
import '@smallwei/avue/dist/index.css'
import { requireRequestClient } from './transport.ts'

/**
 * 字典仍走宿主传输层；Axios 只提供 Avue 所需的调用形状，不建立第二套会话。
 *
 * 传输实现从容器取（`./transport.ts` → `HOST_REQUEST_CLIENT`），不 import
 * `@zjarlin/http` 的 `./client` 模块门面：两个宿主各自绑一份客户端，Avue 的 adapter 跟着
 * 当前容器走，不会互相覆盖。
 */
export function installRuntimeCrud(app: App): void {
  const client = axios.create({
    adapter: async (config) => {
      const method = (config.method || 'get').toLowerCase()
      if (!['get', 'post', 'put', 'delete'].includes(method)) {
        throw new Error(`Unsupported dictionary method: ${method}`)
      }
      const request = requireRequestClient()
      const data = await request[method as 'get' | 'post' | 'put' | 'delete']({
        url: config.url || '',
        params: config.params,
        data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
        mode: 'api',
        signal: config.signal as AbortSignal | undefined
      })
      return { data, status: 200, statusText: 'OK', headers: {}, config }
    }
  })
  Object.assign(window, { Sortable })
  app.use(Avue, { axios: client })
}
