import type { RuntimeCrudService } from '../shared/index.ts'

export interface RuntimeCrudApiAsset {
  kind: 'API'
  code: string
  name: string
  content: { transport: 'host'; method: string; url: string; params?: string; data?: string }
}
export const RUNTIME_CRUD_SOURCE_APIS: readonly RuntimeCrudApiAsset[]

/**
 * 用「按 code 调用登记能力」的函数构造 `RuntimeCrudService` 的沙箱实现。
 *
 * 与 `shared/api.ts` 的 HTTP 实现同契约，所以控制器/页面在沙箱里原样复用。
 */
export function createRuntimeCrudSourceService(
  invokeApi: (code: string, variables: Record<string, unknown>) => Promise<unknown>,
  signal?: AbortSignal
): RuntimeCrudService
