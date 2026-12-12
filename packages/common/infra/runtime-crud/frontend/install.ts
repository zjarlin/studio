import type { App } from 'vue'
import Avue from '@smallwei/avue'
import { createAvueHttpClient } from './avue-http.ts'
import Sortable from 'sortablejs'
import '@smallwei/avue/dist/index.css'

/**
 * 字典仍走宿主传输层；Axios 只提供 Avue 所需的调用形状，不建立第二套会话。
 *
 * 传输实现从容器取（`./transport.ts` → `EDEN_CLIENT`），不 import
 * `@zjarlin/http` 的 `./client` 模块门面：两个宿主各自绑一份客户端，Avue 的 adapter 跟着
 * 当前容器走，不会互相覆盖。
 */
export function installRuntimeCrud(app: App): void {
  const client = createAvueHttpClient()
  Object.assign(window, { Sortable })
  app.use(Avue, { axios: client })
}
