import type { Principal } from '@zjarlin/plugin-sdk/backend'

type RuntimeQuery = Readonly<Record<string, string>>
type RuntimeContext = {
  principal: {
    userId: number
    userType: number
    tenantId: string
    permissions: readonly string[]
    roles: readonly string[]
  }
  visitTenantId: string
}

/** 宿主 `@zjarlin/system-runtime-crud` 的最小结构契约；插件不依赖它的包或数据库连接。 */
export type HostRuntimeCrud = {
  /** 宿主是否声明了这个运行期资源编码；较早的宿主适配器可能未提供，插件会回退到 runtime_resource 表探测。 */
  has?(code: string): boolean | Promise<boolean>
  page(code: string, context: RuntimeContext, query: RuntimeQuery): Promise<unknown>
  create(code: string, context: RuntimeContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  update(code: string, context: RuntimeContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  delete(code: string, context: RuntimeContext, id: string): Promise<unknown>
}

export class RuntimeCrudUnavailableError extends Error {}

/** 从 Cordis 根容器取宿主已登记的 RuntimeCrud；取不到时明确拒绝，不回落到插件私有库。 */
export function resolveRuntimeCrud(ctx: unknown): HostRuntimeCrud | undefined {
  const direct = (ctx as { get?: (name: string) => unknown }).get?.('std:runtime-crud')
  if (direct && typeof (direct as HostRuntimeCrud).page === 'function') return direct as HostRuntimeCrud
  const root = (ctx as { root?: { get?: (name: string) => any } }).root
  const di = root?.get?.('di')
  const service = di?.get?.(Symbol.for('zjarlin.system-runtime-crud.service'), { optional: true })
  return service && typeof service.page === 'function' ? service as HostRuntimeCrud : undefined
}

export function runtimeContextOf(principal: Principal): RuntimeContext {
  const rawId = Number(principal.user)
  const userId = Number.isSafeInteger(rawId) && rawId >= 0 ? rawId : 0
  const permissions = [...new Set([
    ...(principal.actions ?? []),
    ...(principal.role === 'admin' ? ['*:*:*'] : []),
  ])]
  return {
    principal: {
      userId,
      userType: 1,
      tenantId: principal.tenant,
      permissions,
      roles: principal.role === 'admin' ? ['admin', 'super_admin'] : principal.role ? [principal.role] : [],
    },
    visitTenantId: principal.tenant,
  }
}

export function stringQueryOf(query: Record<string, unknown>): RuntimeQuery {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    result[key] = Array.isArray(value) ? value.join(',') : String(value)
  }
  return result
}
