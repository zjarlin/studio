import type { Context } from '@deepseek-ai/cordis'
import type { Database, HttpService, Principal } from '@zjarlin/plugin-sdk/backend'
import {
  DataError, canPerform, createData, deleteData, getData, listData, updateData,
  type ResourceDefinition,
} from './data.ts'
import {
  ResourceError, createResource, deleteResource, definitionOf, introspectTable,
  hasRuntimeRecord, listResources, sourceOf, updateResource, validateDefinition, type ResourceSummary,
} from './resources.ts'
import { pageDescriptorsOf } from './pages.ts'
import { ActionError, actionOf, canRunAction, executeAction, type HostActionGateway } from './actions.ts'
import { resolveRuntimeCrud, runtimeContextOf, RuntimeCrudUnavailableError, stringQueryOf, type HostRuntimeCrud } from './runtime-crud.ts'
import { viewCatalogOf, type LowCodeViewCatalog } from './views.ts'
import { listDepartmentMembers, listDepartments, listUsers, sessionOf } from './identity.ts'

type Contract = { contractKey: string; targetModule: string; routeConfig: unknown; contractConfig: unknown }

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (status: number, msg: string) => reply({ code: status, msg }, status)
const codePattern = /^[a-z][a-z0-9_]{1,63}$/

class PermissionError extends Error {}

async function initialize(database: Database) {
  await database.query(`CREATE TABLE IF NOT EXISTS std_lowcode_resource(
    code TEXT PRIMARY KEY,definition TEXT NOT NULL)`)
  await database.query(`CREATE TABLE IF NOT EXISTS std_lowcode_contract(
    contract_key TEXT PRIMARY KEY,target_module TEXT NOT NULL,
    route_config TEXT NOT NULL,contract_config TEXT NOT NULL)`)
}

async function contracts(database: Database): Promise<Contract[]> {
  const rows = await database.query<{
    contract_key: string; target_module: string; route_config: string; contract_config: string
  }>(`SELECT contract_key,target_module,route_config,contract_config FROM std_lowcode_contract ORDER BY contract_key`)
  return rows.map(row => ({
    contractKey: row.contract_key,
    targetModule: row.target_module,
    routeConfig: JSON.parse(row.route_config),
    contractConfig: JSON.parse(row.contract_config),
  }))
}

function assertPrincipal(principal: Principal | undefined): Principal {
  if (!principal?.tenant) { throw new PermissionError('缺少租户身份') }
  return principal
}

function requireMetadata(principal: Principal, action: 'view' | 'create' | 'update' | 'delete') {
  if (principal.role === 'admin') { return }
  if (action === 'view') { return }
  if (principal.actions?.includes(`lowcode:metadata:${action}`)) { return }
  throw new PermissionError('仅管理员或具备元数据权限的用户可操作')
}

/**
 * 低代码工作台的后端半边。
 *
 * 壳（`std-studio`）把本包当核心包直接装载，因此不再是一条制品插件：
 * `name` 只用于 Cordis 诊断，路由挂在壳自有的 `/api/lowcode/**` 前缀下，
 * 数据库与身份仍只来自壳提供的 `std:db` / 请求主体。
 */
export default {
  name: 'lowcode',
  inject: ['std:db', 'std:http'],
  apply(ctx: Context) {
    const database = ctx.get('std:db') as Database
    const http = ctx.get('std:http') as HttpService
    let ready: Promise<void> | undefined
    const ensure = () => ready ??= initialize(database)

    async function resourceDefinition(code: string) {
      await ensure()
      if (!codePattern.test(code)) { throw new ResourceError('资源标识不合法') }
      const definition = await definitionOf(database, code)
      if (!definition) { throw new ResourceError('低代码资源不存在') }
      return definition
    }

    const actionGateway = () => {
      const context = ctx as unknown as {
        get(name: string): unknown
        root?: { get(name: string): unknown }
      }
      const local = context.get('host:action')
      const gateway = local ?? context.root?.get('host:action')
      return gateway && typeof (gateway as HostActionGateway).execute === 'function'
        ? gateway as HostActionGateway
        : undefined
    }
    const requireRuntimeCrud = (): HostRuntimeCrud => {
      const runtime = resolveRuntimeCrud(ctx)
      if (!runtime) throw new RuntimeCrudUnavailableError('宿主未提供 RuntimeCrud 服务，无法访问宿主运行期资源')
      return runtime
    }
    const runtimePageOf = async (runtime: HostRuntimeCrud, code: string, actor: Principal,
      query: Record<string, unknown> = {}) => {
      const result = await runtime.page(code, runtimeContextOf(actor), stringQueryOf(query)) as {
        list?: unknown[]; total?: unknown
      }
      return { list: Array.isArray(result?.list) ? result.list : [], total: Number(result?.total ?? 0) }
    }
    const usesHostRuntime = async (code: string, definition: ResourceDefinition) => {
      const source = await sourceOf(database, code)
      if (source === 'runtime') return true
      // 低代码自有数据表存在时优先读插件表（例如从旧宿主迁出的字典表）。
      const table = definition.table ?? ''
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) {
        try {
          await database.query(`SELECT 1 FROM ${table} LIMIT 0`)
          return false
        } catch { /* 没有同名数据表，继续判断是否由宿主运行期资源提供 */ }
      }
      const runtime = resolveRuntimeCrud(ctx)
      if (typeof runtime?.has === 'function') return await runtime.has(code)
      // 老宿主没有声明能力：表缺失且宿主 RuntimeCrud 可用时交给宿主（不存在的编码由宿主回 404）。
      return !!runtime || await hasRuntimeRecord(database, code)
    }
    const viewCatalogGateway = () => (ctx as unknown as { get(name: string): unknown }).get('host:view-catalog') as {
      sync(catalog: LowCodeViewCatalog): Promise<unknown>
    } | undefined
    const lowcodeViews = async () => viewCatalogOf(pageDescriptorsOf(await listResources(database)))

    const service = {
      get(code: string) {
        return {
          code,
          async list(principal: Principal, query: Record<string, unknown> = {}) {
            const actor = assertPrincipal(principal)
            const definition = await resourceDefinition(code)
            if (await usesHostRuntime(code, definition)) {
              return runtimePageOf(requireRuntimeCrud(), code, actor, query)
            }
            if (!canPerform(actor, definition, 'read')) { throw new PermissionError('没有读取该资源的权限') }
            return listData(database, definition, query, actor.tenant)
          },
          async get(principal: Principal, id: string | number) {
            const actor = assertPrincipal(principal)
            const definition = await resourceDefinition(code)
            if (await usesHostRuntime(code, definition)) {
              const page = await runtimePageOf(requireRuntimeCrud(), code, actor, {
                id: String(id), pageNo: '1', pageSize: '2',
              })
              return page.list.find(row => String((row as Record<string, unknown>).id) === String(id))
            }
            if (!canPerform(actor, definition, 'read')) { throw new PermissionError('没有读取该资源的权限') }
            return getData(database, definition, id, actor.tenant)
          },
          async create(principal: Principal, data: Record<string, unknown>) {
            const actor = assertPrincipal(principal)
            const definition = await resourceDefinition(code)
            if (await usesHostRuntime(code, definition)) {
              return requireRuntimeCrud().create(code, runtimeContextOf(actor), data)
            }
            if (!canPerform(actor, definition, 'create')) { throw new PermissionError('没有新增该资源数据的权限') }
            return createData(database, definition, data, actor.tenant, actor)
          },
          async update(principal: Principal, data: Record<string, unknown>) {
            const actor = assertPrincipal(principal)
            const definition = await resourceDefinition(code)
            if (await usesHostRuntime(code, definition)) {
              return requireRuntimeCrud().update(code, runtimeContextOf(actor), data)
            }
            if (!canPerform(actor, definition, 'update')) { throw new PermissionError('没有更新该资源数据的权限') }
            return updateData(database, definition, data, actor.tenant, actor)
          },
          async remove(principal: Principal, id: string | number) {
            const actor = assertPrincipal(principal)
            const definition = await resourceDefinition(code)
            if (await usesHostRuntime(code, definition)) {
              return requireRuntimeCrud().delete(code, runtimeContextOf(actor), String(id))
            }
            if (!canPerform(actor, definition, 'delete')) { throw new PermissionError('没有删除该资源数据的权限') }
            return deleteData(database, definition, id, actor.tenant)
          },
          async metadata(principal?: Principal) {
            const definition = await resourceDefinition(code)
            if (principal && !canPerform(principal, definition, 'read')) {
              throw new PermissionError('没有读取该资源的权限')
            }
            return definition
          },
        }
      },
      async listResources(_principal?: Principal): Promise<ResourceSummary[]> {
        await ensure()
        return listResources(database)
      },
      async metadata(code: string) {
        return resourceDefinition(code)
      },
      session(principal: Principal) {
        return sessionOf(assertPrincipal(principal))
      },
      async listUsers(principal: Principal, query?: { keyword?: string; departmentId?: string }) {
        return listUsers(database, assertPrincipal(principal), query)
      },
      async listDepartments(principal: Principal) {
        return listDepartments(database, assertPrincipal(principal))
      },
      async listDepartmentMembers(principal: Principal, departmentId: string) {
        return listDepartmentMembers(database, assertPrincipal(principal), departmentId)
      },
      async refresh() { await ensure() },
    }
    ctx.provide('std:lowcode', service)

    ctx.effect(() => http.register('/api/lowcode/*', async (req, principal) => {
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) { return fail(405, '请求方法不支持') }
      if (!principal.tenant) { return fail(403, '缺少租户身份') }
      const url = new URL(req.url)
      const path = url.pathname.split('/lowcode/').at(-1) ?? ''
      if (path === 'health') {
        return reply({ ready: true, mode: 'readonly-preview', capabilities: ['metadata', 'crud', 'tree-table', 'identity'] })
      }
      await ensure()
      try {
        if (path === 'resources') {
          if (req.method === 'GET') {
            return reply({ list: await listResources(database), mode: 'readonly-preview' })
          }
          if (req.method !== 'POST') { return fail(405, '请求方法不支持') }
          requireMetadata(principal, 'create')
          const created = await createResource(database, await req.json().catch(() => null))
          return reply(created, 201)
        }
        if (path === 'pages') {
          return reply({ list: pageDescriptorsOf(await listResources(database)) })
        }
        if (path === 'views') {
          if (req.method !== 'GET') { return fail(405, '请求方法不支持') }
          return reply(await lowcodeViews())
        }
        if (path === 'views/sync') {
          if (req.method !== 'POST') { return fail(405, '请求方法不支持') }
          if (principal.role !== 'admin') { return fail(403, '仅管理员可同步宿主视图') }
          const gateway = viewCatalogGateway()
          if (!gateway) { return fail(503, '宿主尚未提供视图目录写入器（host:view-catalog）') }
          const catalog = await lowcodeViews()
          const result = await gateway.sync(catalog)
          return reply({ ok: true, result })
        }
        if (path === 'metadata/introspect' && req.method === 'GET') {
          requireMetadata(principal, 'view')
          const table = url.searchParams.get('table') ?? ''
          const code = url.searchParams.get('code') ?? undefined
          return reply(await introspectTable(database, table, code))
        }
        if (path === 'metadata/registration/draft' && req.method === 'POST') {
          requireMetadata(principal, 'create')
          const body = await req.json().catch(() => null) as { table?: string; code?: string } | null
          if (!body?.table) { return fail(400, '请指定数据表') }
          return reply(await introspectTable(database, body.table, body.code))
        }
        if (path === 'metadata/registration/register' && req.method === 'POST') {
          requireMetadata(principal, 'create')
          const created = await createResource(database, await req.json().catch(() => null))
          return reply(created, 201)
        }
        if (path === 'contracts') {
          return reply({ list: (await contracts(database)).map(({ contractKey, targetModule }) => ({ contractKey, targetModule })) })
        }
        if (path === 'identity/session') {
          return reply(sessionOf(principal))
        }
        if (path === 'identity/users' && req.method === 'GET') {
          return reply({
            list: await listUsers(database, principal, {
              keyword: url.searchParams.get('keyword') ?? undefined,
              departmentId: url.searchParams.get('departmentId') ?? undefined,
            }),
          })
        }
        if (path === 'identity/departments' && req.method === 'GET') {
          return reply({ list: await listDepartments(database, principal) })
        }
        const members = path.match(/^identity\/departments\/([^/]+)\/members$/)
        if (members && req.method === 'GET') {
          return reply({ list: await listDepartmentMembers(database, principal, decodeURIComponent(members[1]!)) })
        }
        const contractMatch = path.match(/^contracts\/([^/]+)$/)
        if (contractMatch) {
          const key = decodeURIComponent(contractMatch[1]!)
          const found = (await contracts(database)).find(item => item.contractKey === key)
          return found ? reply(found) : fail(404, '低代码契约不存在')
        }
        const metadataMatch = path.match(/^resources\/([^/]+)\/metadata$/)
        if (metadataMatch && codePattern.test(metadataMatch[1]!)) {
          const resource = (await listResources(database)).find(item => item.code === metadataMatch[1])
          return resource ? reply(resource) : fail(404, '低代码资源不存在')
        }
        const actionPath = path.match(/^resources\/([^/]+)\/actions\/([^/]+)$/)
        if (actionPath && codePattern.test(actionPath[1]!)) {
          if (req.method !== 'POST') { return fail(405, '请求方法不支持') }
          const actor = assertPrincipal(principal)
          const definition = await resourceDefinition(actionPath[1]!)
          const action = actionOf(definition, decodeURIComponent(actionPath[2]!))
          if (!action) { return fail(404, '低代码动作不存在') }
          if (!canRunAction(actor, action)) { return fail(403, '没有执行该动作的权限') }
          const gateway = actionGateway()
          if (!gateway) { return fail(503, '宿主尚未提供动作执行器（host:action）') }
          const body = await req.json().catch(() => null)
          const result = await executeAction(gateway, actor, action, body)
          return reply({ ok: true, ...result })
        }
        const resourcePath = path.match(/^resources\/([^/]+)$/)
        if (resourcePath && req.method !== 'GET') {
          const code = resourcePath[1]!
          try {
            if (req.method === 'PUT') {
              requireMetadata(principal, 'update')
              const body = await req.json().catch(() => null)
              const definition = validateDefinition(code, body?.definition)
              if (await sourceOf(database, code) === 'runtime') {
                await requireRuntimeCrud().update('runtime_resource', runtimeContextOf(principal), {
                  code,
                  definition: JSON.stringify(definition),
                })
                return reply({ code, definition })
              }
              return reply(await updateResource(database, code, body))
            }
            if (req.method === 'DELETE') {
              requireMetadata(principal, 'delete')
              return reply(await deleteResource(database, code))
            }
            return fail(405, '请求方法不支持')
          } catch (error) {
            if (error instanceof ResourceError && error.message === '低代码资源不存在') { return fail(404, error.message) }
            if (error instanceof ResourceError && error.message.includes('资源不存在')) { return fail(404, error.message) }
            throw error
          }
        }
        const dataPath = path.match(/^resources\/([^/]+)\/data$/)
        if (dataPath && codePattern.test(dataPath[1]!)) {
          const svc = service.get(dataPath[1]!)
          try {
            if (req.method === 'GET') {
              const id = url.searchParams.get('id')
              if (id !== null && id !== '') {
                const row = await svc.get(principal, id)
                return row ? reply(row) : fail(404, '记录不存在')
              }
              const query = Object.fromEntries(url.searchParams) as Record<string, string>
              return reply(await svc.list(principal, query))
            }
            if (req.method === 'POST') {
              const body = await req.json().catch(() => null) as Record<string, unknown> | null
              if (!body) { return fail(400, '请提交有效的数据') }
              return reply(await svc.create(principal, body), 201)
            }
            if (req.method === 'PUT') {
              const body = await req.json().catch(() => null) as Record<string, unknown> | null
              if (!body) { return fail(400, '请提交有效的数据') }
              return reply(await svc.update(principal, body))
            }
            if (req.method === 'DELETE') {
              const id = url.searchParams.get('id')
              if (!id) { return fail(400, '缺少记录编号') }
              return reply(await svc.remove(principal, id))
            }
            return fail(405, '请求方法不支持')
          } catch (error) {
            if (error instanceof ResourceError && error.message === '低代码资源不存在') { return fail(404, error.message) }
            throw error
          }
        }
        return fail(404, '低代码接口不存在')
      } catch (error) {
        if (error instanceof PermissionError) { return fail(403, error.message) }
        if (error instanceof RuntimeCrudUnavailableError) { return fail(503, error.message) }
        if (error instanceof ActionError || error instanceof ResourceError || error instanceof DataError) { return fail(422, error.message) }
        if (error && typeof error === 'object') {
          const status = Number((error as { status?: unknown }).status)
          const message = (error as { message?: unknown }).message
          if (Number.isInteger(status) && status >= 400 && status < 500 && typeof message === 'string') return fail(status, message)
        }
        throw error
      }
    }))
  },
}
