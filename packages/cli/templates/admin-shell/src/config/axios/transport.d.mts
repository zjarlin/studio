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
  tenantId?: string | number
}
export type RequestClient = Record<
  'get' | 'post' | 'put' | 'delete' | 'download' | 'upload',
  (options: RequestOptions) => Promise<unknown>
>
export function createRequestClient(options: {
  mode: string
  apiBase: string
  session: () => Session
  demo: DemoTransport
  fetcher?: typeof fetch
}): RequestClient
