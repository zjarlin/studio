export interface RuntimeCrudApiAsset {
  kind: 'API'
  code: string
  name: string
  content: { transport: 'host'; method: string; url: string; params?: string; data?: string }
}
export const RUNTIME_CRUD_SOURCE_APIS: readonly RuntimeCrudApiAsset[]
export interface RuntimeCrudSourceRequestConfig {
  url: string
  params?: Record<string, unknown>
  data?: unknown
  mode?: string
  signal?: AbortSignal
}
export function createRuntimeCrudSourceRequest(invokeApi: (code: string, variables: Record<string, unknown>) => Promise<unknown>): Record<'get' | 'post' | 'put' | 'delete', <T = unknown>(config: RuntimeCrudSourceRequestConfig) => Promise<T>>
