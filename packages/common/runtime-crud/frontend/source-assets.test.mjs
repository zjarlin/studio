import test from 'node:test'
import assert from 'node:assert/strict'
import { RUNTIME_CRUD_SOURCE_APIS, createRuntimeCrudSourceRequest } from './source-assets.mjs'
import { validateApiContent } from '../../online-openapi/frontend/api-content.mjs'
import { createController, initialState } from './controller.mjs'

test('五类声明方法/路径固定，资源只经编码参数传输，响应保持原状', async () => {
  const requests = []
  const response = { option: { column: [{ prop: 'name', dicData: [{ label: '本地', value: 1 }] }] } }
  const request = createRuntimeCrudSourceRequest(async (code, variables) => { requests.push({ code, variables }); return response })
  const resource = '设备 空间'
  for (const asset of RUNTIME_CRUD_SOURCE_APIS) {
    assert.equal(validateApiContent(asset.content), true)
    const config = { url: asset.content.url.replace('{{resource}}', encodeURIComponent(resource)), params: { pageNo: 2 }, data: { name: '中文' }, mode: 'api' }
    assert.equal(await request[asset.content.method.toLowerCase()](config), response)
  }
  assert.deepEqual(requests, [
    { code: 'runtime_crud_metadata', variables: { resource } },
    { code: 'runtime_crud_page', variables: { resource, params: { pageNo: 2 } } },
    { code: 'runtime_crud_create', variables: { resource, data: { name: '中文' } } },
    { code: 'runtime_crud_update', variables: { resource, data: { name: '中文' } } },
    { code: 'runtime_crud_delete', variables: { resource, params: { pageNo: 2 } } }
  ])
})

test('未登记URL、跨方法、路径穿越、凭据配置和动态dicUrl均明确拒绝', async () => {
  let calls = 0
  const request = createRuntimeCrudSourceRequest(async () => { calls++; return { option: { group: [{ column: [{ dicUrl: '/dict' }] }] } } })
  for (const url of ['https://host/runtime-crud/a/page', '/runtime-crud/a/page?all=1', '/runtime-crud/%2F/page', '/runtime-crud/%252e/page', '/runtime-crud/../page', '/dict']) await assert.rejects(request.get({ url }))
  await assert.rejects(request.post({ url: '/runtime-crud/a/page' }))
  await assert.rejects(request.get({ url: '/runtime-crud/a/page', headers: { authorization: 'x' } }))
  assert.equal(calls, 0)
  await assert.rejects(request.get({ url: '/runtime-crud/a/metadata' }), /动态字典尚未登记API映射:|动态字典尚未登记API映射：option.group.0.column.0.dicUrl/)
})

test('原controller与桥组合保留查询/分页、cleanRow、403及资源切换晚响应', async () => {
  const calls = []
  let finish
  const request = createRuntimeCrudSourceRequest(async (code, variables) => {
    calls.push({ code, variables })
    if (variables.resource === 'late') return new Promise(resolve => { finish = resolve })
    if (variables.resource === 'forbidden') throw new Error('HTTP 403')
    if (code === 'runtime_crud_metadata') return { code: variables.resource, option: { rowKey: 'id' }, permissions: { read: true, create: true, update: true, delete: true } }
    if (code === 'runtime_crud_page') return { list: [{ id: 1, name: variables.resource }], total: 21 }
    return true
  })
  const state = initialState(), controller = createController(request, state, { failed: 'failed', invalid: 'invalid', denied: 'denied', missingId: 'id' })
  const late = controller.select('late')
  await controller.select('current')
  finish({ code: 'late', option: {}, permissions: { read: true } })
  await late
  assert.equal(state.rows[0].name, 'current')
  await controller.search({ name: '中文', $internal: true })
  await controller.current(2)
  assert.deepEqual(calls.at(-1).variables.params, { name: '中文', pageNo: 2, pageSize: 10 })
  await controller.update({ id: 1, name: '新', $index: 2 }, 0)
  assert.deepEqual(calls.find(call => call.code === 'runtime_crud_update').variables.data, { id: 1, name: '新' })
  await controller.select('forbidden')
  assert.equal(state.error, 'HTTP 403')
  controller.dispose()
})
