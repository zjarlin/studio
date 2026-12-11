import type { DemoTransport } from './session-demo.mjs'
// `RequestFetcher` 随请求层搬进 `@zjarlin/http/contract`（原 `ui-kit/shared/http.ts`，已删）。
// 指向旧路径的类型声明不会报错，只会让 `fetcher` 退化成 `any` —— 最安静的那种失效。
import type { RequestFetcher } from './contract.ts'
export interface RequestOptions {
  url: string
  mode?: 'api'
  params?: object
  data?: unknown
  headers?: HeadersInit
  signal?: AbortSignal
}
export interface Session {
  accessToken?: string
  refreshToken?: string
  tenantId?: string | number
  /** 被访问租户；缺省时与 `tenantId` 相同（单租户宿主）。 */
  visitTenantId?: string | number
}
export type RequestClient = Record<
  'get' | 'post' | 'postOriginal' | 'put' | 'delete' | 'download' | 'upload' | 'raw',
  (options: RequestOptions) => Promise<unknown>
>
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
