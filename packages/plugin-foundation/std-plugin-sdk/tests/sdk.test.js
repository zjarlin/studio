import { expect, test } from 'bun:test'
import { defineManifest, definePlugin as defineRootPlugin } from '@zjarlin/plugin-sdk'
import { auth, lowCodeService as lowCodeFrontend, permissionService, registerPage, registerPageAgent } from '@zjarlin/plugin-sdk/frontend'
import { definePlugin, http, lowCodeService as lowCodeBackend, registerAgentTool } from '@zjarlin/plugin-sdk/backend'

const valid = { schemaVersion: 1, hostApi: 1, id: 'std-plugin-example', name: 'Example', publisher: 'example', version: '1.0.0', entry: { backend: 'backend/index.mjs' } }
const action = { code: 'alert-ack', name: '确认告警', requests: ['POST /iot/alerts/acknowledge'] }
const scoped = { ...valid, scopedOperator: true, scopedActions: [action] }

test('definePlugin 保持 Cordis 插件形状，不额外加约束', () => {
  const fn = ctx => { void ctx }
  const obj = { name: 'object-plugin', apply() {} }
  expect(defineRootPlugin(fn)).toBe(fn)
  expect(defineRootPlugin(obj)).toBe(obj)
})

test('清单不允许路径逃逸、自依赖或冒充内置插件', () => {
  expect(defineManifest(valid)).toBe(valid)
  for (const patch of [{ requires: [valid.id] }, { builtIn: true }, { entry: { backend: 'backend/../private.mjs' } }]) {
    expect(() => defineManifest({ ...valid, ...patch })).toThrow()
  }
})

test('细分操作只对声明独立操作授权的后端入口开放', () => {
  expect(defineManifest(scoped)).toBe(scoped)
  for (const patch of [{ scopedOperator: false }, { scopedOperator: undefined }, { entry: { frontend: 'frontend/index.mjs' } }]) {
    expect(() => defineManifest({ ...scoped, ...patch })).toThrow('scopedOperator')
  }
  const maximum = Array.from({ length: 64 }, (_, i) => ({ ...action, code: `item-${i}`, requests: [`PUT /items/${i}`] }))
  expect(defineManifest({ ...scoped, scopedActions: maximum }).scopedActions).toBe(maximum)
  for (const scopedActions of [null, [], [null], [...maximum, action], [action, { ...action, requests: ['PUT /other'] }],
    [action, { ...action, code: 'other' }], [{ ...action, requests: [...action.requests, ...action.requests] }]]) {
    expect(() => defineManifest({ ...scoped, scopedActions })).toThrow()
  }
})

test('操作清单只接受有界的操作码、名称和精确写入请求', () => {
  const validate = patch => defineManifest({ ...scoped, scopedActions: [{ ...action, ...patch }] })
  const longest = 'POST /' + 'a'.repeat(250)
  const requests = [longest, 'PATCH /a-b/c_2', 'DELETE /a-b/c_2', ...Array.from({ length: 125 }, (_, i) => `PUT /items/${i}`)]
  expect(validate({ code: 'x'.repeat(64), name: '名'.repeat(64), requests }).scopedActions[0].requests).toBe(requests)
  for (const patch of [{ code: '1x' }, { code: 'Upper' }, { code: 'x'.repeat(65) }, { name: ' ' }, { name: '名'.repeat(65) },
    { unexpected: true }, { requests: [] }, { requests: [...requests, 'POST /other'] }]) {
    expect(() => validate(patch)).toThrow()
  }
  for (const request of [null, 'GET /items', 'post /items', 'POST  /items', 'POST /api/plugins', 'POST /api/plugins/items',
    'POST /items/*', 'POST /items?id=1', 'POST /items/', 'PUT /items/../x', 'POST /items//x', longest + 'x']) {
    expect(() => validate({ requests: [request] })).toThrow()
  }
})

test('registerPage 原样透传菜单层级与权限声明', () => {
  const page = {
    id: 'notice',
    title: '公告管理',
    icon: 'bell',
    layout: 'mobile',
    menu: { parentName: ['系统管理', '消息中心'], path: '/system/message/notice', order: 5, hidden: true, permission: 'system:notice:view' },
    actions: [{ id: 'add', name: '新增', permission: 'system:notice:add' }],
    mount: () => {},
  }
  let registered
  const ctx = { get: () => ({ register(key, item) { registered = item; return () => {} } }), effect: fn => fn() }
  registerPage(ctx, page)
  expect(registered).toBe(page)
  expect(registered.menu).toBe(page.menu)
  expect(registered.actions).toBe(page.actions)
  expect(registered.layout).toBe('mobile')
})

test('registerPageAgent 注册页面助手能力并由效果释放', () => {
  const active = new Set()
  const dispose = []
  const ctx = { get: () => ({ register(options) { active.add(options); return () => active.delete(options) } }), effect: fn => dispose.push(fn()) }
  const options = { id: () => 'page', prompt: () => '页面提示词', getContext: () => ({}), tools: [] }
  registerPageAgent(ctx, options)
  expect([...active][0]).toBe(options)
  dispose.forEach(fn => fn())
  expect(active.size).toBe(0)
})

test('registerAgentTool 注册服务端领域工具并由效果释放', () => {
  const active = new Set()
  const cleanup = []
  const ctx = { get: () => ({ register(tool) { active.add(tool); return () => active.delete(tool) } }), effect: fn => cleanup.push(fn()) }
  const tool = { name: 'query_devices', description: '查询设备', parameters: { type: 'object' }, execute: () => [] }
  registerAgentTool(ctx, tool)
  expect([...active][0]).toBe(tool)
  cleanup.forEach(fn => fn())
  expect(active.size).toBe(0)
})

test('页面与 HTTP 处理器由插件生命周期释放', () => {
  const active = new Set()
  const cleanup = []
  const ctx = { get: () => ({ register(key) { active.add(key); return () => active.delete(key) } }), effect: fn => cleanup.push(fn()) }
  definePlugin({ name: 'example', apply(c) { registerPage(c, {}); http(c, '/test', () => new Response()) } }).apply(ctx)
  expect(active.size).toBe(2)
  cleanup.reverse().forEach(dispose => dispose())
  expect(active.size).toBe(0)
})

test('跨插件服务只通过 SDK 抽象读取，缺失时明确报错', () => {
  const service = { get: () => ({}), session: async () => ({ user: 'u', tenant: 't' }) }
  const session = { principal: { value: { user: 'u', tenant: 't', role: 'admin' } } }
  const permission = { can: () => true, snapshot: () => ({ permissions: [], roles: [] }) }
  const values = new Map([['std:lowcode', service], ['std:auth', session], ['std:permission', permission]])
  const ctx = { get: name => values.get(name) }
  expect(lowCodeFrontend(ctx)).toBe(service)
  expect(lowCodeBackend(ctx)).toBe(service)
  expect(auth(ctx)).toBe(session)
  expect(permissionService(ctx)).toBe(permission)
  expect(() => lowCodeFrontend({ get: () => undefined })).toThrow('缺少 std:lowcode 服务')
  expect(() => lowCodeBackend({ get: () => undefined })).toThrow('缺少 std:lowcode 服务')
  expect(() => auth({ get: () => undefined })).toThrow('缺少 std:auth 服务')
  expect(() => permissionService({ get: () => undefined })).toThrow('缺少 std:permission 服务')
})
