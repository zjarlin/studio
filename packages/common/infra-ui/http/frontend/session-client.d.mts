import type { DemoTransport } from './session-demo.mjs'
// `RequestOptions` / `RequestClient` / `RequestFetcher` 只有一份真源：
// `@zjarlin/http/contract`。声明文件里再抄一份会让 `mode: 'demo'` 这类调用
// 在类型层被挡下，而运行期其实是支持的。
import type { RequestClient, RequestFetcher, RequestOptions } from './contract.ts'
export type { RequestClient, RequestOptions }
export interface Session {
  accessToken?: string
  refreshToken?: string
  tenantId?: string | number
  /** 被访问租户；缺省时与 `tenantId` 相同（单租户宿主）。 */
  visitTenantId?: string | number
}
export function createRequestClient(options: {
  mode: string
  apiBase: string
  session: () => Session
  demo?: DemoTransport
  refreshSession?: () => Promise<boolean>
  /** 请求 403 时判断会话租户与令牌租户是否分叉；由认证宿主注入。 */
  tenantDrifted?: (session: Session) => boolean
  /**
   * 「网络那一跳」。收窄成 `(string, RequestInit)` 而不是 `typeof fetch`：
   * 全部调用点传的都是拼好的字符串 url，宿主实现（进程内传输）也就不必伪造
   * `RequestInfo | URL` 的另外两个分支 —— 声称支持却没有用例，比不收窄更危险。
   */
  fetcher?: RequestFetcher
}): RequestClient
