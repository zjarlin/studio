import pages from './pages.json'
import type { Roles } from './roles.ts'
import type { Tenants } from './tenants.ts'
import type { Audit } from './audit.ts'
import type { Organization } from './organization.ts'

type PageContext = {
  principal?: {
    tenantId?: string
    permissions?: readonly string[]
    roles?: readonly string[]
  }
}

type Services = {
  roles: Pick<Roles, 'page' | 'write'>
  tenants: Pick<Tenants, 'page' | 'write'>
  audit: Pick<Audit, 'page'>
  organization: Pick<Organization, 'page' | 'write'>
}

type PageResult = { list: unknown[]; total: number | string }
type ResourceKind = 'role' | 'dept' | 'post' | 'tenant' | 'tenant_package' | 'login_log' | 'operate_log'

const resources = new Map<string, ResourceKind>(Object.entries(pages).map(([kind, resource]) => [resource.code, kind as ResourceKind]))

function denied(context: PageContext) {
  const principal = context.principal
  if (!principal) return true
  return !principal.roles?.includes('super_admin') && !principal.permissions?.includes('*:*:*')
}

async function bodyOf(response: Response): Promise<unknown> {
  const value = await response.json().catch(() => null)
  if (!response.ok) {
    const message = value && typeof value === 'object'
      ? String((value as { msg?: unknown; message?: unknown }).msg ?? (value as { message?: unknown }).message ?? `宿主运行期资源请求失败（${response.status}）`)
      : `宿主运行期资源请求失败（${response.status}）`
    throw Object.assign(new Error(message), { status: response.status })
  }
  return value
}

/**
 * 标准宿主的内置运行期资源适配器。
 *
 * 低代码页面使用 `system_role` 等稳定资源编码，真实数据与不变量仍归宿主领域服务；
 * 适配器不暴露数据库连接，也不允许绕过现有角色、组织和租户写规则。
 */
export function createSystemRuntimeCrud(services: Services) {
  const page = async (code: string, context: PageContext, query: Readonly<Record<string, string>>) => {
    if (denied(context)) throw Object.assign(new Error('没有运行期资源访问权限'), { status: 403 })
    const kind = resources.get(code)
    if (!kind) throw Object.assign(new Error(`宿主运行期资源不存在：${code}`), { status: 404 })
    const tenant = context.principal?.tenantId ?? ''
    const params = new URLSearchParams(query)
    if (kind === 'role') return await bodyOf(await services.roles.page(params)) as PageResult
    if (kind === 'login_log' || kind === 'operate_log') return await bodyOf(await services.audit.page(kind, tenant, params)) as PageResult
    if (kind === 'dept' || kind === 'post') return await bodyOf(await services.organization.page(kind, tenant, params)) as PageResult
    return await bodyOf(await services.tenants.page(kind, tenant, params)) as PageResult
  }

  const write = async (action: 'create' | 'update' | 'delete', code: string, context: PageContext, input: Readonly<Record<string, unknown>> | string) => {
    if (denied(context)) throw Object.assign(new Error('没有运行期资源访问权限'), { status: 403 })
    const kind = resources.get(code)
    if (!kind || kind === 'login_log' || kind === 'operate_log') {
      throw Object.assign(new Error(`宿主运行期资源不支持写入：${code}`), { status: 405 })
    }
    const method = action === 'create' ? 'POST' : action === 'update' ? 'PUT' : 'DELETE'
    const url = new URL(`/system/${kind.replace('_', '-')}/${action}`, 'http://stdlib.invalid')
    const request = new Request(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: action === 'delete' ? undefined : JSON.stringify(input),
    })
    const tenant = context.principal?.tenantId ?? ''
    if (kind === 'role') return await bodyOf(await services.roles.write(request))
    if (kind === 'dept' || kind === 'post') return await bodyOf(await services.organization.write(kind, tenant, request))
    return await bodyOf(await services.tenants.write(kind, tenant, request))
  }

  return {
    has: (code: string) => resources.has(code),
    page,
    create: (code: string, context: PageContext, input: Readonly<Record<string, unknown>>) => write('create', code, context, input),
    update: (code: string, context: PageContext, input: Readonly<Record<string, unknown>>) => write('update', code, context, input),
    delete: (code: string, context: PageContext, id: string) => write('delete', code, context, id),
  }
}
