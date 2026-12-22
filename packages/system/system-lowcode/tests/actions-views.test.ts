import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { memoryDatabase } from './database.ts'
import plugin from '../backend/index.ts'
import { actionDefinitionErrors, normalizeActions } from '../shared/actions.ts'
import { viewCatalogOf } from '../backend/views.ts'

async function harness(withGateways = true) {
  const database = memoryDatabase()
  await database.query('CREATE TABLE std_lowcode_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
  await database.query('CREATE TABLE std_lowcode_contract(contract_key TEXT PRIMARY KEY,target_module TEXT NOT NULL,route_config TEXT NOT NULL,contract_config TEXT NOT NULL)')
  const definition = {
    id: 'id',
    code: 'order',
    table: 'demo_order',
    menu: { name: '订单审批', path: '/business/order', parentPath: '/business', parentName: '业务管理', sort: 10, visible: true, permission: 'order:view' },
    page: { type: 'crud', title: '订单审批' },
    permissions: { read: 'order:view', create: 'order:create', update: 'order:update', delete: 'order:delete' },
    option: { column: [{ prop: 'id', label: '编号', type: 'input' }] },
    actions: [{
      id: 'approve', name: '审批', permission: 'order:approve', scope: 'row',
      binding: { kind: 'online-code', target: 'approve_order' }, confirm: '确认审批？',
    }],
  }
  await database.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['order', JSON.stringify(definition)])
  const routes = new Map<string, Function>()
  const ctx = new Context()
  const calls: unknown[] = []
  ctx.provide('std:db', database)
  ctx.provide('std:http', { register(path: string, handler: Function) { routes.set(path, handler); return () => routes.delete(path) } })
  if (withGateways) {
    ;(ctx as any).provide('host:action', {
      async execute(input: unknown) {
        calls.push(input)
        return { message: '已审批', data: { approved: true }, refresh: true }
      },
    })
    ;(ctx as any).provide('host:view-catalog', {
      async sync(catalog: unknown) {
        calls.push(catalog)
        return { synced: true }
      },
    })
  }
  const fiber = await ctx.plugin(plugin)
  const call = (method: string, path: string, body?: unknown, principal: Record<string, unknown> = { tenant: 'local', user: 'tester', role: 'admin' }) => {
    const request = new Request(`http://localhost/api/lowcode/${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return routes.get('/api/lowcode/*')!(request, principal)
  }
  return { database, call, calls, async close() { await fiber.dispose(); await database.close() } }
}

test('自定义动作必须是声明式绑定，不能把源码塞进元数据', () => {
  const valid = [{ id: 'approve', name: '审批', permission: 'order:approve', scope: 'row', binding: { kind: 'online-code', target: 'approve_order' } }]
  expect(actionDefinitionErrors(valid)).toEqual([])
  expect(normalizeActions(valid)[0]).toMatchObject({ id: 'approve', scope: 'row', binding: { kind: 'online-code', target: 'approve_order' } })
  expect(actionDefinitionErrors([{ ...valid[0], code: 'export default function () {}' }]).join('\n')).toContain('不能内嵌代码')
  expect(actionDefinitionErrors([{ ...valid[0], permission: '' }]).join('\n')).toContain('必须声明权限码')
  expect(actionDefinitionErrors([{ ...valid[0], id: 'delete' }]).join('\n')).toContain('内置动作标识')
})

test('视图清单把页面与按钮编译成宿主目录声明', () => {
  const catalog = viewCatalogOf([{
    code: 'order', id: 'lc_order', title: '订单审批', icon: 'grid', kind: 'crud', source: 'lowcode',
    menu: { parentName: '业务管理', path: '/business/order', order: 10, hidden: false, permission: 'order:view' },
    actions: [{ id: 'approve', name: '审批', permission: 'order:approve', order: 2 }],
    page: { type: 'crud', title: '订单审批' },
  }])
  expect(catalog).toMatchObject({ schemaVersion: 1, application: 'system-lowcode', packages: ['system-lowcode'] })
  expect(catalog.menus.map(item => [item.type, item.name, item.path, item.parentMetaId])).toEqual([
    [1, '业务管理', '/business', null],
    [2, '订单审批', 'order', 'directory:/business'],
    [3, '审批', '', 'system-lowcode:lc_order'],
  ])
  expect(catalog.menus[2]).toMatchObject({ metaId: 'system-lowcode:lc_order#btn-approve', permission: 'order:approve', visible: true })
})

test('动作端点校验动作权限并把鉴权上下文交给宿主动作网关', async () => {
  const app = await harness()
  try {
    const forbidden = await app.call('POST', 'resources/order/actions/approve', { row: { id: 7 }, query: {} },
      { tenant: 'local', user: 'operator', role: 'operator', actions: [] })
    expect(forbidden.status).toBe(403)
    const accepted = await app.call('POST', 'resources/order/actions/approve', { row: { id: 7 }, query: { keyword: '甲' } },
      { tenant: 'local', user: 'operator', role: 'operator', actions: ['order:approve'] })
    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({ ok: true, message: '已审批', data: { approved: true }, refresh: true })
    expect(app.calls[0]).toMatchObject({
      binding: { kind: 'online-code', target: 'approve_order' },
      payload: { row: { id: 7 }, query: { keyword: '甲' } },
      actor: { tenant: 'local', user: 'operator', actions: ['order:approve'] },
    })
  } finally { await app.close() }
})

test('视图同步端点只提交目录声明，宿主未提供写入器时明确失败', async () => {
  const app = await harness()
  try {
    const listed = await (await app.call('GET', 'views')).json()
    expect(listed.menus.some((item: any) => item.type === 2 && item.metaId === 'system-lowcode:lc_order')).toBe(true)
    const synced = await app.call('POST', 'views/sync')
    expect(synced.status).toBe(200)
    expect(app.calls.at(-1)).toMatchObject({ application: 'system-lowcode' })
  } finally { await app.close() }
  const missing = await harness(false)
  try {
    const response = await missing.call('POST', 'views/sync')
    expect(response.status).toBe(503)
    expect((await response.json()).msg).toContain('host:view-catalog')
  } finally { await missing.close() }
})

test('没有 has 声明能力的老宿主：缺失数据表的低代码资源仍走宿主 RuntimeCrud', async () => {
  const database = memoryDatabase()
  await database.query('CREATE TABLE std_lowcode_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
  const definition = {
    code: 'system_operate_log', table: 'system_operate_log', id: 'id',
    menu: { name: '操作日志', visible: true },
    option: { column: [{ prop: 'id', label: '编号', type: 'input' }] },
  }
  await database.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['system_operate_log', JSON.stringify(definition)])
  const hostRuntime = {
    async page() { return { list: [{ id: 9 }], total: 1 } },
    async create() { return true }, async update() { return true }, async delete() { return true },
  }
  const routes = new Map<string, Function>()
  const ctx = new Context()
  ctx.provide('std:db', database)
  ctx.provide('std:http', { register(path: string, handler: Function) { routes.set(path, handler); return () => routes.delete(path) } })
  ;(ctx as any).provide('std:runtime-crud', hostRuntime)
  const fiber = await ctx.plugin(plugin)
  try {
    const response = await routes.get('/api/lowcode/*')!(
      new Request('http://localhost/api/lowcode/resources/system_operate_log/data?pageNo=1&pageSize=20'),
      { tenant: 'default', user: 'u', role: 'admin' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ list: [{ id: 9 }], total: 1 })
  } finally { await fiber.dispose(); await database.close() }
})

test('宿主 RuntimeCrud 声明资源且没有同名数据表时走宿主数据，不依赖 runtime_resource 表', async () => {
  const database = memoryDatabase()
  await database.query('CREATE TABLE std_lowcode_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
  const definition = {
    code: 'system_operate_log', table: 'system_operate_log', id: 'id',
    menu: { name: '操作日志', path: 'operate-log-page', visible: true, parentPath: '/system/log', parentName: ['系统管理', '日志管理'] },
    permissions: { read: 'GET:/system/operate-log/**', create: '', update: '', delete: '' },
    option: { column: [{ prop: 'id', label: '编号', type: 'input' }, { prop: 'action', label: '操作内容', type: 'input' }] },
  }
  await database.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['system_operate_log', JSON.stringify(definition)])
  const calls: string[] = []
  const hostRuntime = {
    has(code: string) { return code === 'system_operate_log' },
    async page(code: string, _context: unknown, query: unknown) {
      calls.push(`page:${code}`)
      expect(query).toEqual({ pageNo: '1', pageSize: '20' })
      return { list: [{ id: 3, action: 'GET /api/login 成功 (200)' }], total: '1' }
    },
    async create(code: string) { calls.push(`create:${code}`); return { id: 4 } },
    async update(code: string) { calls.push(`update:${code}`); return true },
    async delete(code: string) { calls.push(`delete:${code}`); return true },
  }
  const routes = new Map<string, Function>()
  const ctx = new Context()
  ctx.provide('std:db', database)
  ctx.provide('std:http', { register(path: string, handler: Function) { routes.set(path, handler); return () => routes.delete(path) } })
  ;(ctx as any).provide('std:runtime-crud', hostRuntime)
  const fiber = await ctx.plugin(plugin)
  const call = (method: string, path: string, body?: unknown) => {
    const request = new Request(`http://localhost/api/lowcode/${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    return routes.get('/api/lowcode/*')!(request, { tenant: 'default', user: 'anonymous', role: 'admin' })
  }
  try {
    const listed = await call('GET', 'resources/system_operate_log/data?pageNo=1&pageSize=20')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({ list: [{ id: 3, action: 'GET /api/login 成功 (200)' }], total: 1 })
    expect((await call('POST', 'resources/system_operate_log/data', { action: 'x' })).status).toBe(201)
    expect((await call('PUT', 'resources/system_operate_log/data', { id: 3, action: 'y' })).status).toBe(200)
    expect((await call('DELETE', 'resources/system_operate_log/data?id=3')).status).toBe(200)
    expect(calls).toEqual([
      'page:system_operate_log', 'create:system_operate_log', 'update:system_operate_log', 'delete:system_operate_log',
    ])
  } finally { await fiber.dispose(); await database.close() }
})

test('runtime 元数据页面自举后，CRUD 与元数据编辑都经宿主 RuntimeCrud，访问真实宿主表', async () => {
  const database = memoryDatabase()
  await database.query('CREATE TABLE std_lowcode_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
  await database.query('CREATE TABLE runtime_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
  const definition = {
    code: 'system_role', table: 'system_role', id: 'id', tenantColumn: 'tenant_id',
    menu: { name: '角色管理', path: '/system/role', visible: true },
    page: { type: 'crud', title: '角色管理' },
    permissions: { read: 'system:role:read', create: 'system:role:create', update: 'system:role:update', delete: 'system:role:delete' },
    option: { column: [{ prop: 'id', label: '编号', type: 'input' }, { prop: 'name', label: '角色名称', type: 'input' }] },
  }
  await database.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['system_role', JSON.stringify(definition)])
  await database.query('INSERT INTO runtime_resource(code,definition) VALUES(?,?)', ['system_role', JSON.stringify(definition)])
  const routes = new Map<string, Function>()
  const calls: { method: string; code: string; input?: unknown }[] = []
  const hostRuntime = {
    async page(code: string, _context: unknown, _query: unknown) {
      calls.push({ method: 'page', code })
      return { list: [{ id: 7, name: '管理员' }], total: '1' }
    },
    async create(code: string, _context: unknown, input: unknown) { calls.push({ method: 'create', code, input }); return { id: 8 } },
    async update(code: string, _context: unknown, input: unknown) { calls.push({ method: 'update', code, input }); return true },
    async delete(code: string, _context: unknown, id: unknown) { calls.push({ method: 'delete', code, input: id }); return true },
  }
  const ctx = new Context()
  ctx.provide('std:db', database)
  ctx.provide('std:http', { register(path: string, handler: Function) { routes.set(path, handler); return () => routes.delete(path) } })
  ;(ctx as any).provide('std:runtime-crud', hostRuntime)
  const fiber = await ctx.plugin(plugin)
  const call = (method: string, path: string, body?: unknown) => {
    const request = new Request(`http://localhost/api/lowcode/${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    return routes.get('/api/lowcode/*')!(request, { tenant: '7', user: '1', role: 'admin' })
  }
  try {
    const listed = await call('GET', 'resources/system_role/data?pageNo=1&pageSize=20')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({ list: [{ id: 7, name: '管理员' }], total: 1 })
    expect((await call('POST', 'resources/system_role/data', { name: '审计员' })).status).toBe(201)
    expect((await call('PUT', 'resources/system_role/data', { id: 7, name: '管理员改' })).status).toBe(200)
    const updated = await call('PUT', 'resources/system_role', { definition: { ...definition, menu: { ...definition.menu, name: '角色与权限' } } })
    expect(updated.status).toBe(200)
    expect(calls.map(item => `${item.method}:${item.code}`)).toEqual([
      'page:system_role', 'create:system_role', 'update:system_role',
    ])
  } finally { await fiber.dispose(); await database.close() }
})
