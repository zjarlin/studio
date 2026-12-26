import type { Context } from '@deepseek-ai/cordis'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { RuntimeResource, grmModelOf } from '@zjarlin/entity-model/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { RuntimeCrud, type RuntimeCrudApi } from '@zjarlin/system-runtime-crud/backend'
import { Db, modelOfDescriptor, registerDescriptors } from '@zjarlin/tgm-ext/backend'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { LOG_RESOURCE_CODES, domainResources } from './system/domain-resources.ts'

/**
 * 壳侧的运行期资源登记。
 *
 * 这一行让「元数据管理」本身成为一条可渲染资源：登记表 `runtime_resource` 的读写、
 * 校验与描述符发布全部由 `@zjarlin/system-runtime-crud` 完成，壳不再维护第二套 CRUD。
 */
export const REGISTRY_RESOURCE = {
  code: 'runtime_resource',
  table: 'runtime_resource',
  id: 'code',
  permissions: {
    read: 'runtime_resource:read',
    create: 'runtime_resource:create',
    update: 'runtime_resource:update',
    delete: 'runtime_resource:delete',
  },
  menu: {
    name: '元数据管理',
    path: 'metadata',
    parentPath: '/system/platform',
    icon: 'grid',
    sort: 90,
    visible: true,
  },
  option: {
    title: '元数据管理',
    rowKey: 'code',
    column: [
      {
        prop: 'code',
        label: '资源编码',
        type: 'input',
        search: true,
        searchOperator: 'like',
        rules: [{ required: true, message: '资源编码不能为空', trigger: 'blur' }],
        storage: { column: 'code', type: 'string', nullable: false, create: true, update: false },
      },
      {
        prop: 'definition',
        label: '资源定义',
        type: 'textarea',
        storage: { column: 'definition', type: 'string', nullable: false, create: true, update: true },
      },
    ],
  },
} as const

/**
 * 「系统管理」下的二级目录：字典/配置类页面默认归入「平台配置」，其余保持平级。
 *
 * 只认 `parentPath === '/system'`：管理员在元数据管理里改成别的父目录后不再改写。
 */
const SYSTEM_CHILD_GROUPS: Readonly<Record<string, string>> = {
  dict_type: '/system/platform',
  dict_data: '/system/platform',
  system_config: '/system/platform',
}

function groupSystemMenu(code: string, definition: string): string {
  const parentPath = SYSTEM_CHILD_GROUPS[code]
  if (!parentPath || definition === '{}') return definition
  let doc: unknown
  try { doc = JSON.parse(definition) } catch { return definition }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return definition
  const record = doc as Record<string, unknown>
  const menu = record.menu
  if (!menu || typeof menu !== 'object' || Array.isArray(menu)) return definition
  const menuRecord = menu as Record<string, unknown>
  if (menuRecord.parentPath !== '/system') return definition
  return JSON.stringify({ ...record, menu: { ...menuRecord, parentPath } })
}

/**
 * 旧低代码登记的收口迁移。
 *
 * `system-lowcode` 退役后 `std_lowcode_resource` 不再被读取：字典等既有页面必须
 * 搬进 `runtime_resource`，否则升级后菜单直接消失。领域资源（部门/角色/岗位等）
 * 的数据与元数据已由 `domainResources` 接管，旧定义里的 `system_*` 表早已不存在，
 * 只保留一行占位登记，让资源清单继续列出这些系统页。
 */
async function migrateLegacyLowcode(db: HostDatabase): Promise<void> {
  const domainCodes = new Set(domainResources.map(item => item.code))
  const logCodes = new Set(LOG_RESOURCE_CODES)
  let rows: Array<{ code: string; definition: string }> = []
  try {
    rows = await db.query<{ code: string; definition: string }>(
      'SELECT code,definition FROM std_lowcode_resource ORDER BY code')
  } catch { /* 新库没有旧表 */ }
  for (const row of rows) {
    // 日志只走 operation-log 一个入口：旧登记行不再搬进 runtime_resource，已有的一并清掉。
    if (logCodes.has(row.code)) continue
    const definition = domainCodes.has(row.code) ? '{}' : groupSystemMenu(row.code, row.definition)
    await db.query(
      'INSERT INTO runtime_resource(code,definition) VALUES(?,?) ON CONFLICT(code) DO NOTHING',
      [row.code, definition],
    )
  }
}

/** 已落库的登记按默认分组补齐（只把仍挂在 `/system` 的改到二级目录，手写改动保留）。 */
async function regroupSystemResources(db: HostDatabase): Promise<void> {
  for (const [code, parentPath] of Object.entries(SYSTEM_CHILD_GROUPS)) {
    const [row] = await db.query<{ definition: string }>(
      'SELECT definition FROM runtime_resource WHERE code=?', [code])
    if (!row) continue
    const next = groupSystemMenu(code, row.definition)
    if (next === row.definition) continue
    await db.query('UPDATE runtime_resource SET definition=? WHERE code=?', [next, code])
  }
}

/** 写入内置登记行与领域资源占位；已存在的手写登记原样保留（不覆盖）。 */
export async function seedRuntimeRegistry(db: HostDatabase): Promise<void> {
  await db.query(
    'INSERT INTO runtime_resource(code,definition) VALUES(?,?) ON CONFLICT(code) DO NOTHING',
    ['runtime_resource', JSON.stringify(REGISTRY_RESOURCE)],
  )
  await migrateLegacyLowcode(db)
  await regroupSystemResources(db)
  for (const code of LOG_RESOURCE_CODES) {
    await db.query('DELETE FROM runtime_resource WHERE code=?', [code])
  }
  for (const item of domainResources) {
    await db.query(
      'INSERT INTO runtime_resource(code,definition) VALUES(?,?) ON CONFLICT(code) DO NOTHING',
      [item.code, '{}'],
    )
  }
}

export type RuntimeCrudDatabaseConfig = {
  readonly driver: 'bun-sqlite' | 'postgres'
  readonly options: { readonly location: string } | { readonly url: string }
}

/** 壳的 `STD_DATABASE_URL` → ts-grm 连接配置。方言判定只在这里做一次。 */
export function runtimeCrudDatabaseConfig(url: string): RuntimeCrudDatabaseConfig {
  if (url.startsWith('sqlite:')) {
    const location = url.slice('sqlite:'.length)
    if (location === '') throw Error('请配置 sqlite:<路径> 或 PostgreSQL URL')
    // 内存库无法被第二条连接共享；壳用文件库，测试夹具直接用文件路径。
    if (location === ':memory:') throw Error('运行期 CRUD 需要可共享的 SQLite 文件，不能使用 :memory:')
    return { driver: 'bun-sqlite', options: { location } }
  }
  if (/^postgres(ql)?:\/\//.test(url)) {
    return { driver: 'postgres', options: { url } }
  }
  throw Error('请配置 sqlite:<路径> 或 PostgreSQL URL')
}

/**
 * 在壳的 Cordis 根上打开 ts-grm 连接并装配 `RuntimeCrud`。
 *
 * 与壳自己的 `HostDatabase` 是同一份库的第二条连接：SQLite 走 `bun:sqlite`（同一引擎、
 * 文件锁），PostgreSQL 走 `pg` 连接池。登记表模型 `RuntimeResource` 必须在 `ready()`
 * 之前注册 —— 运行期 CRUD 读登记表走 `queries(): RuntimeResource`。
 */
export async function openRuntimeCrud(
  ctx: Context,
  databaseUrl: string,
): Promise<{ readonly runtime: RuntimeCrud; readonly dispose: () => Promise<void> }> {
  const config = runtimeCrudDatabaseConfig(databaseUrl)
  const fiber = await ctx.plugin(Db, {
    driver: config.driver,
    options: 'location' in config.options
      ? { location: config.options.location }
      : { url: config.options.url },
  })
  const db = ctx.get('grmDb') as Db
  db.useDriver(config.driver === 'postgres' ? postgresDriver : bunSqliteDriver)
  const descriptor = grmModelOf(RuntimeResource)
  registerDescriptors([descriptor])
  db.registerModels('std-studio-runtime-crud', [modelOfDescriptor(descriptor)])
  await db.ready()
  return { runtime: new RuntimeCrud(db), dispose: () => fiber.dispose() }
}

export type RuntimeCrudHttpPrincipal = {
  readonly user: string
  readonly tenant: string
  readonly role?: 'admin' | 'operator' | 'viewer'
}

export type ShellRuntimeCrudOptions = {
  readonly runtime: RuntimeCrudApi
  /** 非管理员角色的权限码（与 `/api/session` 下发的那份同源）。 */
  readonly permissionsOf: (role: string) => Promise<readonly string[]>
  /** 登记表里的全部编码（含无表名的领域资源行，供运行期 CRUD 跳过解析后的补录）。 */
  readonly registeredCodes?: () => Promise<readonly string[]>
}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

function failureOf(error: unknown): Response | undefined {
  if (isPlatformError(error)) return json({ code: error.status, msg: error.message }, error.status)
  if (error instanceof Error && 'status' in error && typeof error.status === 'number') {
    const status = error.status
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return json({ code: status, msg: error.message }, status)
    }
  }
  return undefined
}

function queryRecordOf(url: URL): Record<string, string> {
  const record: Record<string, string> = {}
  for (const [key, value] of url.searchParams) record[key] = value
  return record
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    throw Object.assign(Error('资源编码非法'), { status: 400 })
  }
}

async function objectBodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(Error('请求体必须是 JSON 对象'), { status: 400 })
  }
  return body as Record<string, unknown>
}

function httpContextOf(
  principal: RuntimeCrudHttpPrincipal,
  permissions: readonly string[],
): HttpContext {
  const rawId = Number(principal.user)
  const userId = Number.isSafeInteger(rawId) && rawId >= 0 ? rawId : 0
  const admin = principal.role === 'admin'
  return {
    principal: {
      userId,
      userType: 1,
      tenantId: principal.tenant,
      permissions: admin ? [...permissions, '*:*:*'] : [...permissions],
      roles: admin ? ['admin', 'super_admin'] : principal.role ? [principal.role] : [],
    },
    visitTenantId: principal.tenant,
  }
}

/**
 * `/api/plugins/runtime-crud/**` 的壳侧入口。
 *
 * 与 `@zjarlin/system-runtime-crud` 的 `runtimeCrudHttpPlugin` 同一组路径与语义，
 * 但直接落到壳的 `PluginRoutes`（Bun + Response），不引入 Elysia 适配器。
 * 错误沿用 `{ code, msg }`（前端错误提取只认这两个键）。
 */
export function createRuntimeCrudHttpHandler(options: ShellRuntimeCrudOptions) {
  const { runtime, permissionsOf } = options
  return async function handle(request: Request, principal: RuntimeCrudHttpPrincipal): Promise<Response> {
    const url = new URL(request.url)
    const marker = '/runtime-crud'
    const index = url.pathname.indexOf(marker)
    const sub = index >= 0 ? url.pathname.slice(index + marker.length) : '/'
    const segments = sub.split('/').filter(Boolean)
    try {
      if (!principal.tenant) throw Object.assign(Error('缺少租户身份'), { status: 403 })
      const role = principal.role ?? 'viewer'
      const permissions = role === 'admin' ? ['*:*'] : await permissionsOf(role)
      const context = httpContextOf(principal, permissions)
      if (segments.length === 1) {
        const [head] = segments
        if (head === 'resources' && request.method === 'GET') {
          const entries = await runtime.resources(context) as Array<{ code: string }>
          // 日志只走 operation-log 一个入口：登记表里历史留下的 `system_*_log` 行不再露出。
          const logCodes = new Set(LOG_RESOURCE_CODES)
          const visible = entries.filter(item => !logCodes.has(item.code))
          const registered = new Set(await options.registeredCodes?.() ?? [])
          const known = new Set(visible.map(item => item.code))
          const domain = principal.role === 'admin'
            ? domainResources
              .filter(item => !known.has(item.code) && registered.has(item.code))
              .map(item => ({
                code: item.code,
                label: item.label,
                menu: item.menu,
                metadataEditable: false,
              }))
            : []
          return json([...visible, ...domain])
        }
        if (head === 'tables' && request.method === 'GET') {
          return json(await runtime.registrableTables(context))
        }
      }
      if (segments[0] === 'registration' && segments[1] === 'draft' && request.method === 'GET') {
        return json(await runtime.registrationDraft(context, {
          table: url.searchParams.get('table') ?? '',
          ...(url.searchParams.get('code') ? { code: url.searchParams.get('code')! } : {}),
          ...(url.searchParams.get('columns') ? { columns: url.searchParams.get('columns')!.split(',').filter(Boolean) } : {}),
          ...(url.searchParams.get('tenantColumn') ? { tenantColumn: url.searchParams.get('tenantColumn')! } : {}),
          ...(url.searchParams.get('title') ? { title: url.searchParams.get('title')! } : {}),
        }))
      }
      if (segments.length === 2) {
        const code = decodeSegment(segments[0]!)
        const action = segments[1]
        if (action === 'metadata' && request.method === 'GET') {
          return json(await runtime.metadata(code, context))
        }
        if (action === 'page' && request.method === 'GET') {
          return json(await runtime.page(code, context, queryRecordOf(url)))
        }
        if (action === 'create' && request.method === 'POST') {
          return json(await runtime.create(code, context, await objectBodyOf(request)), 200)
        }
        if (action === 'update' && request.method === 'PUT') {
          return json(await runtime.update(code, context, await objectBodyOf(request)), 200)
        }
        if (action === 'delete' && request.method === 'DELETE') {
          const id = url.searchParams.get('id')?.trim() ?? ''
          if (id.length === 0) throw Object.assign(Error('缺少主键'), { status: 400 })
          return json(await runtime.delete(code, context, id), 200)
        }
      }
      return json('资源不存在', 404)
    } catch (error) {
      const response = failureOf(error)
      if (response) return response
      throw error
    }
  }
}
