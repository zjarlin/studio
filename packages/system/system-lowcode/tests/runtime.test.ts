import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { memoryDatabase } from './database.ts'
import plugin from '../backend/index.ts'

const admin = { user: 'admin', tenant: 't1', role: 'admin' as const }
const viewer = { user: 'viewer', tenant: 't1', role: 'viewer' as const }

async function setup() {
  const db = memoryDatabase()
  const routes = new Map<string, Function>()
  const ctx = new Context()
  ctx.provide('std:db', db)
  ctx.provide('std:http', {
    register(path: string, handler: Function) { routes.set(path, handler); return () => routes.delete(path) },
  })
  const fiber = await ctx.plugin(plugin)
  const call = (method: string, url: string, body?: unknown, principal: Record<string, unknown> = admin) =>
    routes.get('/api/lowcode/*')!(new Request('http://localhost' + url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), principal)
  return { db, ctx, routes, fiber, call }
}

test('std:lowcode 服务提供资源 CRUD、元数据与内置页面定义', async () => {
  const { db, ctx, fiber } = await setup()
  try {
    const service = ctx.get('std:lowcode') as any
    await service.refresh()
    await db.query(`CREATE TABLE demo_item(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,sort INTEGER,tenant_id TEXT,deleted INTEGER DEFAULT 0,create_time TEXT,update_time TEXT)`)
    const definition = {
      id: 'id', table: 'demo_item', tenantColumn: 'tenant_id',
      permissions: { read: 'demo:read', create: 'demo:create', update: 'demo:update', delete: 'demo:delete' },
      option: { column: [
        { prop: 'id', label: '编号', type: 'input', display: false, storage: { type: 'long', column: 'id', create: false, update: false, generate: true } },
        { prop: 'name', label: '名称', type: 'input', storage: { type: 'string', column: 'name' } },
        { prop: 'sort', label: '排序', type: 'number', storage: { type: 'long', column: 'sort' } },
      ] },
    }
    await db.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['demo_item', JSON.stringify(definition)])

    const item = service.get('demo_item')
    expect((await item.list(admin)).total).toBe(0)
    const created = await item.create(admin, { name: '甲', sort: 2 }) as { id: number }
    expect(created.id).toBeGreaterThan(0)
    await item.create(admin, { name: '乙', sort: 1 })
    const listed = await item.list(admin, { pageNo: 1, pageSize: 10 })
    expect(listed.total).toBe(2)
    expect(listed.list[0].name).toBe('乙')
    expect((await item.get(admin, created.id))?.name).toBe('甲')
    expect(await item.update(admin, { id: created.id, name: '甲改', sort: 3 })).toBe(true)
    expect((await item.get(admin, created.id))?.name).toBe('甲改')
    expect(await item.remove(admin, created.id)).toBe(true)
    expect((await item.list(admin)).total).toBe(1)

    const resources = await service.listResources()
    expect(resources.some((entry: any) => entry.code === 'system_dept_person' && entry.source === 'builtin')).toBe(true)
    expect((await service.get('system_dept_person').metadata()).page.type).toBe('tree-table')
  } finally {
    await fiber.dispose()
    await db.close()
  }
})

test('std:lowcode 服务校验资源权限并保留租户隔离', async () => {
  const { db, ctx, fiber } = await setup()
  try {
    const service = ctx.get('std:lowcode') as any
    await service.refresh()
    await db.query(`CREATE TABLE secure_item(id INTEGER PRIMARY KEY AUTOINCREMENT,tenant_id TEXT,name TEXT,deleted INTEGER DEFAULT 0)`)
    const definition = {
      id: 'id', table: 'secure_item', tenantColumn: 'tenant_id',
      permissions: { read: 'secure:read', create: 'secure:create', update: '', delete: 'secure:delete' },
      option: { column: [
        { prop: 'id', label: '编号', type: 'input', display: false, storage: { type: 'long', column: 'id', create: false, update: false, generate: true } },
        { prop: 'name', label: '名称', type: 'input', storage: { type: 'string', column: 'name' } },
      ] },
    }
    await db.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', ['secure_item', JSON.stringify(definition)])
    const item = service.get('secure_item')
    await expect(item.list(viewer)).rejects.toThrow('权限')
    const reader = { ...viewer, actions: ['secure:read'] }
    expect((await item.list(reader)).total).toBe(0)
    await expect(item.create(reader, { name: 'x' })).rejects.toThrow('权限')
    await expect(item.update(admin, { id: 1, name: 'x' })).rejects.toThrow('权限')
    expect((await item.list({ ...admin, tenant: 't2' })).total).toBe(0)
  } finally {
    await fiber.dispose()
    await db.close()
  }
})

test(' std:lowcode 提供人员、部门和登录态只读 API', async () => {
  const { db, ctx, fiber } = await setup()
  try {
    await db.query(`CREATE TABLE studio_department(id INTEGER PRIMARY KEY AUTOINCREMENT,tenant TEXT NOT NULL,name TEXT NOT NULL,sort INTEGER DEFAULT 0,status INTEGER DEFAULT 1,parent_id INTEGER)`)
    await db.query(`CREATE TABLE studio_account(tenant TEXT NOT NULL,username TEXT NOT NULL,account_role TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(tenant,username))`)
    await db.query(`CREATE TABLE studio_department_member(tenant TEXT NOT NULL,username TEXT NOT NULL,department_id INTEGER NOT NULL)`)
    await db.query(`INSERT INTO studio_department(id,tenant,name,sort,status,parent_id) VALUES(1,'t1','总部',1,1,NULL),(2,'t1','研发部',2,1,1),(3,'t2','外租户',1,1,NULL)`)
    await db.query(`INSERT INTO studio_account(tenant,username,account_role,enabled) VALUES('t1','alice','admin',1),('t1','bob','viewer',1),('t2','eve','operator',1)`)
    await db.query(`INSERT INTO studio_department_member(tenant,username,department_id) VALUES('t1','alice',2),('t2','eve',3)`)
    const service = ctx.get('std:lowcode') as any
    expect(service.session(admin)).toMatchObject({ user: 'admin', tenant: 't1', role: 'admin' })
    const departments = await service.listDepartments(admin)
    expect(departments.map((row: any) => row.name)).toEqual(['总部', '研发部'])
    expect(departments[1].parentId).toBe('1')
    expect((await service.listUsers(admin)).map((row: any) => row.user)).toEqual(['alice', 'bob'])
    expect((await service.listUsers(admin, { keyword: 'ali' })).map((row: any) => row.user)).toEqual(['alice'])
    expect((await service.listDepartmentMembers(admin, '2')).map((row: any) => row.user)).toEqual(['alice'])
    expect((await service.listUsers({ ...admin, tenant: 't2' })).map((row: any) => row.user)).toEqual(['eve'])
  } finally {
    await fiber.dispose()
    await db.close()
  }
})

test('内置部门-人员左树右表：页面描述与成员关联查询', async () => {
  const { db, ctx, call, fiber } = await setup()
  try {
    await db.query(`CREATE TABLE studio_department(id INTEGER PRIMARY KEY AUTOINCREMENT,tenant TEXT NOT NULL,name TEXT NOT NULL,sort INTEGER DEFAULT 0,status INTEGER DEFAULT 1,parent_id INTEGER)`)
    await db.query(`CREATE TABLE studio_account(tenant TEXT NOT NULL,username TEXT NOT NULL,account_role TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(tenant,username))`)
    await db.query(`CREATE TABLE studio_department_member(tenant TEXT NOT NULL,username TEXT NOT NULL,department_id INTEGER NOT NULL)`)
    await db.query(`INSERT INTO studio_department(id,tenant,name,sort,status,parent_id) VALUES(1,'t1','总部',1,1,NULL),(2,'t1','研发部',2,1,1)`)
    await db.query(`INSERT INTO studio_account(tenant,username,account_role,enabled) VALUES('t1','alice','admin',1),('t1','bob','viewer',1)`)
    await db.query(`INSERT INTO studio_department_member(tenant,username,department_id) VALUES('t1','alice',2)`)
    const service = ctx.get('std:lowcode') as any
    const people = await service.get('system_person').list(admin, { departmentId: '2' })
    expect(people.list.map((row: any) => row.username)).toEqual(['alice'])
    const allPeople = await service.get('system_person').list(admin, {})
    expect(allPeople.list.map((row: any) => row.username).sort()).toEqual(['alice', 'bob'])
    const pages = await (await call('GET', '/api/lowcode/pages')).json() as any
    const deptPerson = pages.list.find((page: any) => page.code === 'system_dept_person')
    expect(deptPerson).toMatchObject({ kind: 'tree-table', menu: { path: '/system/organization/dept-person', parentName: ['系统管理', 'RBAC'] } })
    expect(deptPerson.page.tree.resource).toBe('system_dept')
    expect(deptPerson.page.table.resource).toBe('system_person')
  } finally {
    await fiber.dispose()
    await db.close()
  }
})

test('元数据接口支持完整定义、页面元数据与表结构内省', async () => {
  const { db, call, fiber } = await setup()
  try {
    const pageDefinition = {
      code: 'page_only',
      menu: { name: '页面元数据', path: '/system/page-only', parentPath: '/system', parentName: '系统管理' },
      page: { type: 'crud', title: '页面元数据' },
    }
    expect((await call('POST', '/api/lowcode/resources', { code: 'page_only', definition: pageDefinition })).status).toBe(201)
    expect((await (await call('GET', '/api/lowcode/resources/page_only/metadata')).json()).source).toBe('lowcode')
    const updated = { ...pageDefinition, menu: { ...pageDefinition.menu, name: '页面元数据改' } }
    expect((await call('PUT', '/api/lowcode/resources/page_only', { definition: updated })).status).toBe(200)
    expect((await (await call('GET', '/api/lowcode/resources/page_only/metadata')).json()).definition.menu.name).toBe('页面元数据改')

    await db.query(`CREATE TABLE demo_introspect(id INTEGER PRIMARY KEY AUTOINCREMENT,tenant_id TEXT,name TEXT NOT NULL,deleted INTEGER DEFAULT 0,create_time TEXT)`)
    const introspect = await (await call('GET', '/api/lowcode/metadata/introspect?table=demo_introspect&code=demo_intro')).json() as any
    expect(introspect.code).toBe('demo_intro')
    expect(introspect.definition.tenantColumn).toBe('tenant_id')
    expect(introspect.excluded.map((row: any) => row.column)).toEqual(expect.arrayContaining(['tenant_id', 'deleted', 'create_time']))
    expect(introspect.definition.option.column.some((column: any) => column.prop === 'name' && column.rules?.[0]?.required)).toBe(true)

    expect((await call('DELETE', '/api/lowcode/resources/page_only')).status).toBe(200)
    expect((await call('GET', '/api/lowcode/resources/page_only/metadata')).status).toBe(404)
  } finally {
    await fiber.dispose()
    await db.close()
  }
})
