import { expect, test } from 'bun:test'
import { defineManifest } from '@zjarlin/plugin-sdk'
import { registerPage } from '@zjarlin/plugin-sdk/frontend'
import { definePlugin, http } from '@zjarlin/plugin-sdk/backend'

const valid = { schemaVersion: 1, hostApi: 1, id: 'std-plugin-example', name: 'Example', publisher: 'example', version: '1.0.0', entry: { backend: 'backend/index.mjs' } }
const action = { code: 'alert-ack', name: '确认告警', requests: ['POST /iot/alerts/acknowledge'] }
const scoped = { ...valid, scopedOperator: true, scopedActions: [action] }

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

test('页面与 HTTP 处理器由插件生命周期释放', () => {
  const active = new Set()
  const cleanup = []
  const ctx = { get: () => ({ register(key) { active.add(key); return () => active.delete(key) } }), effect: fn => cleanup.push(fn()) }
  definePlugin({ name: 'example', apply(c) { registerPage(c, {}); http(c, '/test', () => new Response()) } }).apply(ctx)
  expect(active.size).toBe(2)
  cleanup.reverse().forEach(dispose => dispose())
  expect(active.size).toBe(0)
})
