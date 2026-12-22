import { expect, test } from 'bun:test'
import {
  cloneDefinition, definitionProblems, emptyDefinition, menuFullPath, menuParentLabel,
  normalizeDefinition, parseDefinition, renameColumnReferences,
} from '../frontend/metadata.ts'
import { createLowCodeService } from '../frontend/api.ts'

test('元数据解析区分空串、语法错误与形状错误', () => {
  expect(parseDefinition('')).toEqual({ doc: null, error: '' })
  expect(parseDefinition('{ bad')).toEqual({ doc: null, error: 'syntax' })
  expect(parseDefinition('[]')).toEqual({ doc: null, error: 'shape' })
  expect(parseDefinition('{"code":"demo"}').doc).toEqual({ code: 'demo' })
})

test('规范化保留未知字段、补齐容器且不修改入参', () => {
  const input = {
    code: 'demo',
    table: 'demo_table',
    tenantColumn: '',
    custom: { keep: true },
    option: { column: [{ prop: 'name', storage: { column: 'name', type: 'string' }, futureKey: 1 }] },
  }
  const snapshot = structuredClone(input)
  const doc = normalizeDefinition(input, 'demo')
  expect(input).toEqual(snapshot)
  expect('tenantColumn' in doc).toBe(false)
  expect(doc.custom).toEqual({ keep: true })
  expect(doc.option?.column?.[0]?.futureKey).toBe(1)
  expect(doc.permissions).toEqual({})
  expect(doc.menu).toEqual({})
})

test('列改名同步物理列、主键与 rowKey 引用', () => {
  const doc = normalizeDefinition({
    code: 'demo', table: 'demo_table', id: 'id',
    option: { rowKey: 'id', column: [{ prop: 'id', storage: { column: 'id' } }] },
  }, 'demo')
  renameColumnReferences(doc, 'id', 'uuid')
  expect(doc.id).toBe('uuid')
  expect(doc.option?.rowKey).toBe('uuid')
  expect(doc.option?.column?.[0]?.storage?.column).toBe('uuid')
})

test('保存前检查发现重复字段、空权限告警与左树配置缺失', () => {
  const doc = normalizeDefinition({
    code: 'demo', table: 'demo_table',
    permissions: { read: '', create: 'demo:create', update: 'demo:update', delete: 'demo:delete' },
    page: { type: 'tree-table', tree: {} },
    option: { column: [
      { prop: 'name', storage: { column: 'name' } },
      { prop: 'name', storage: { column: 'name' } },
    ] },
  }, 'demo')
  const problems = definitionProblems(doc, 'demo')
  expect(problems.some(item => item.code === 'prop-duplicate' && item.severity === 'error')).toBe(true)
  expect(problems.some(item => item.code === 'column-duplicate' && item.severity === 'error')).toBe(true)
  expect(problems.some(item => item.code === 'permission-empty' && item.severity === 'warning')).toBe(true)
  expect(problems.some(item => item.code === 'tree-resource-missing' && item.severity === 'error')).toBe(true)
})

test('菜单路径与多级父目录展示保持一致', () => {
  expect(menuFullPath({ parentPath: '/system/log', path: 'login-log-page' })).toBe('/system/log/login-log-page')
  expect(menuFullPath({ path: '/system/metadata' })).toBe('/system/metadata')
  expect(menuParentLabel({ parentName: ['系统管理', 'RBAC'] })).toBe('系统管理 / RBAC')
  expect(menuParentLabel({ parentName: '系统管理' })).toBe('系统管理')
})

test('复制元数据时同步新资源编码但保留未知字段', () => {
  const doc = cloneDefinition({
    code: 'builtin', name: '内置', source: 'builtin',
    definition: { code: 'builtin', custom: 1, menu: { name: '内置' } },
  }, 'builtin_copy')
  expect(doc.code).toBe('builtin_copy')
  expect(doc.custom).toBe(1)
  expect(emptyDefinition('x').page?.type).toBe('crud')
})

test('前端 lowCodeService.get(code) 通过 SDK 抽象契约访问插件接口', async () => {
  const calls: { url: string; method: string }[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method })
    if (url.includes('/resources/demo/data?id=7') && method === 'GET') return Response.json({ id: 7, name: '甲' })
    if (url.includes('/resources/demo/data?id=7') && method === 'DELETE') return Response.json(true)
    if (url.includes('/resources/demo/data') && method === 'GET') return Response.json({ total: 1, list: [{ id: 7, name: '甲' }] })
    if (url.includes('/resources/demo/data') && method === 'POST') return Response.json({ id: 8 }, { status: 201 })
    if (url.includes('/resources/demo/data') && method === 'PUT') return Response.json(true)
    if (url.includes('/resources/demo/data') && method === 'DELETE') return Response.json(true)
    if (url.endsWith('/resources')) return Response.json({ list: [{ code: 'demo', name: '演示', source: 'lowcode', definition: {} }] })
    if (url.endsWith('/resources/demo/metadata')) return Response.json({ code: 'demo', name: '演示', source: 'lowcode', definition: {} })
    if (url.endsWith('/pages')) return Response.json({ list: [] })
    if (url.endsWith('/identity/session')) return Response.json({ user: 'u', tenant: 't', role: 'admin' })
    if (url.includes('/identity/users')) return Response.json({ list: [{ id: 'u', user: 'u', tenant: 't' }] })
    if (url.endsWith('/identity/departments')) return Response.json({ list: [{ id: '1', name: '总部' }] })
    if (url.endsWith('/identity/departments/1/members')) return Response.json({ list: [{ id: 'u', user: 'u', tenant: 't' }] })
    return new Response(null, { status: 404 })
  }) as typeof fetch
  try {
    let refreshed = 0
    const service = createLowCodeService({ onRefresh: async () => { refreshed += 1 } })
    const demo = service.get<{ id: number; name: string }>('demo')
    expect((await demo.list({ pageNo: 2, pageSize: 20 })).total).toBe(1)
    expect(await demo.get(7)).toEqual({ id: 7, name: '甲' })
    expect(await demo.create({ name: '乙' })).toEqual({ id: 8 })
    expect(await demo.update({ id: 7, name: '甲改' })).toBe(true)
    expect(await demo.remove(7)).toBe(true)
    expect((await demo.metadata()).code).toBe('demo')
    expect((await service.listResources()).map(item => item.code)).toEqual(['demo'])
    expect((await service.session()).user).toBe('u')
    expect((await service.listUsers({ keyword: 'u' })).map(item => item.user)).toEqual(['u'])
    expect((await service.listDepartments()).map(item => item.name)).toEqual(['总部'])
    expect((await service.listDepartmentMembers('1')).length).toBe(1)
    await service.refresh()
    expect(refreshed).toBe(1)
    expect(calls.some(call => call.method === 'POST')).toBe(true)
  } finally {
    globalThis.fetch = original
  }
})

test('保存前检查拦截没有权限码或内嵌源码的动作', () => {
  const doc = normalizeDefinition({
    code: 'demo', page: { type: 'crud' }, table: 'demo_table',
    option: { column: [{ prop: 'id', storage: { column: 'id' } }] },
    actions: [{ id: 'approve', name: '审批', permission: '', scope: 'row', binding: { kind: 'online-code', target: 'approve' }, code: 'x' }],
  }, 'demo')
  const messages = definitionProblems(doc, 'demo').filter(item => item.code === 'action-invalid').map(item => item.message).join('\n')
  expect(messages).toContain('必须声明权限码')
  expect(messages).toContain('不能内嵌代码')
})
