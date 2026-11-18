import type { DemoTransport } from '../../features/system-demo/model.mjs'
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
  'get' | 'post' | 'postOriginal' | 'put' | 'delete' | 'download' | 'upload',
  (options: RequestOptions) => Promise<unknown>
>
export function createRequestClient(options: {
  mode: string
  apiBase: string
  session: () => Session
  demo: DemoTransport
  refreshSession?: () => Promise<boolean>
  fetcher?: typeof fetch
}): RequestClient
