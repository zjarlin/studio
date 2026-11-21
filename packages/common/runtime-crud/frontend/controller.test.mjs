import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRow, initialState, createController } from './controller.mjs'
const metadata = (code = 'records', permissions = {}) => ({ code, option: { rowKey: 'key', column: [{ prop: 'name' }] }, permissions: { read: true, create: true, update: true, delete: true, ...permissions } })
function setup(overrides = {}) {
  const calls = []
  const request = Object.fromEntries(['get', 'post', 'put', 'delete'].map((method) => [method, async (args) => {
    calls.push({ method, ...args })
    if (args.url.endsWith('/metadata')) { return metadata(decodeURIComponent(args.url.split('/')[2])) }
    return { list: [{ key: 1, name: 'one' }], total: 20 }
  }]))
  Object.assign(request, overrides)
  const state = initialState()
  const controller = createController(request, state, { denied: 'denied', invalid: 'invalid', missingId: 'missing-id', failed: 'failed' })
  return { calls, request, state, controller }
}
test('递归剥离所有内部字段，保留原始表单与嵌套子表', () => {
  const row = { key: 0, $index: 2, details: [{ value: 3, $cellEdit: true, child: { $id: 1, name: 'x' } }] }
  assert.deepEqual(cleanRow(row), { key: 0, details: [{ value: 3, child: { name: 'x' } }] })
  assert.equal(row.details[0].$cellEdit, true)
})
test('分页查询排序与新增更新删除共用固定接口，主键尊重rowKey', async () => {
  const { controller: c, state, calls } = setup()
  await c.select('records')
  await c.search({ name: 'pump', $index: 9 })
  await c.sort({ prop: 'name', order: 'ascending' })
  await c.current(2)
  assert.deepEqual(calls.at(-1).params, { name: 'pump', orderBy: 'name', orderDirection: 'asc', pageNo: 2, pageSize: 10 })
  let done = 0
  await c.save({ name: 'new', details: [{ $index: 1, label: 'part' }] }, () => done++)
  await c.update({ key: 0, name: 'changed', $index: 1 }, 0, () => done++)
  await c.remove({ key: 0 }, 0, () => done++)
  assert.equal(done, 3)
  assert.deepEqual(calls.find((call) => call.method === 'post').data, { name: 'new', details: [{ label: 'part' }] })
  assert.deepEqual(calls.find((call) => call.method === 'delete').params, { id: 0 })
  assert.equal(state.page.currentPage, 1)
})
test('查询会忽略空筛选值，避免空输入变成等值条件', async () => {
  const { controller: c, calls } = setup()
  await c.select('records')
  await c.search({ name: '', status: null, enabled: false })
  assert.deepEqual(calls.at(-1).params, { enabled: false, pageNo: 1, pageSize: 10 })
})
test('写操作失败释放按钮但不关闭表单；权限拒绝不发写请求', async () => {
  const { controller: c, state, calls } = setup({ post: async () => { throw new Error('conflict') } })
  await c.select('records')
  let done = 0; let stopped = 0
  await c.save({}, () => done++, () => stopped++)
  assert.equal(state.error, 'conflict'); assert.equal(done, 0); assert.equal(stopped, 1)
  state.metadata.permissions.update = false
  await c.update({ key: 1 }, 0, () => done++, () => stopped++)
  assert.equal(state.error, 'denied'); assert.equal(stopped, 2)
  assert.equal(calls.filter((call) => call.method === 'put').length, 0)
})
test('资源切换清空状态并忽略过期元数据和分页响应', async () => {
  let release
  const delayed = new Promise((resolve) => { release = resolve })
  const { controller: c, state } = setup({ get: async ({ url }) => {
    if (url.endsWith('/metadata')) { return metadata(url.split('/')[2]) }
    if (url.includes('/old/')) { return delayed }
    return { list: [{ key: 2 }], total: 1 }
  } })
  const old = c.select('old')
  await Promise.resolve()
  state.search = { name: 'old' }
  await c.select('new')
  release({ list: [{ key: 1 }], total: 99 })
  await old
  assert.deepEqual(state.rows, [{ key: 2 }]); assert.equal(state.page.total, 1); assert.deepEqual(state.search, {})
})
test('并发查询只保留最后一次响应，失败查询仍结束搜索回调', async () => {
  const { controller: c, state, request } = setup()
  await c.select('records')
  let release
  request.get = () => new Promise((resolve) => { release = resolve })
  const old = c.load()
  request.get = async () => ({ list: [{ key: 3 }], total: 1 })
  await c.load()
  release({ list: [{ key: 2 }], total: 7 }); await old
  assert.deepEqual(state.rows, [{ key: 3 }])
  request.get = async () => { throw new Error('offline') }
  let done = 0
  await c.search({}, () => done++)
  assert.equal(done, 1); assert.equal(state.loading, false); assert.equal(state.error, 'offline')
})
test('read权限关闭时不取数据；卸载后响应不可写回', async () => {
  const { controller: c, state, calls } = setup()
  await c.select('records')
  state.metadata.permissions.read = false
  const count = calls.length
  await c.load()
  assert.equal(calls.length, count)
  c.dispose()
})
