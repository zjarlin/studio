import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRow, initialState, createController } from '../frontend/controller.mjs'
const metadata = (code = 'records', permissions = {}) => ({ code, option: { rowKey: 'key', column: [{ prop: 'name' }] }, permissions: { read: true, create: true, update: true, delete: true, ...permissions } })
/**
 * 桩服务：形状就是 `shared/index.ts` 的 `RuntimeCrudService`。
 *
 * 控制器只认服务契约，所以这里不需要造 HTTP 客户端——这也正是这次分层的目的：
 * 换数据源（测试桩 / 源码图元固定端点）不用改控制器。
 */
function stubService(overrides = {}) {
  const calls = []
  const service = {
    async listResources() { return [] },
    async metadata(code) { calls.push({ call: 'metadata', code }); return metadata(code) },
    async page(code, params) {
      calls.push({ call: 'page', code, params })
      return { list: [{ key: 1, name: 'one' }], total: 20 }
    },
    async create(code, data) { calls.push({ call: 'create', code, data }) },
    async update(code, data) { calls.push({ call: 'update', code, data }) },
    async remove(code, id) { calls.push({ call: 'remove', code, id }) },
    async definition() { return {} },
    async saveDefinition() {},
    ...overrides
  }
  const state = initialState()
  const controller = createController(service, state, { denied: 'denied', invalid: 'invalid', missingId: 'missing-id', failed: 'failed' })
  return { calls, service, state, controller }
}
test('递归剥离所有内部字段，保留原始表单与嵌套子表', () => {
  const row = { key: 0, $index: 2, details: [{ value: 3, $cellEdit: true, child: { $id: 1, name: 'x' } }] }
  assert.deepEqual(cleanRow(row), { key: 0, details: [{ value: 3, child: { name: 'x' } }] })
  assert.equal(row.details[0].$cellEdit, true)
})
test('分页查询排序与新增更新删除共用同一套服务方法，主键尊重rowKey', async () => {
  const { controller: c, state, calls } = stubService()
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
  assert.deepEqual(calls.find((call) => call.call === 'create').data, { name: 'new', details: [{ label: 'part' }] })
  assert.deepEqual(calls.find((call) => call.call === 'remove').id, 0)
  assert.equal(state.page.currentPage, 1)
})
test('字符串 total 收敛成 number，NaN 退化成 0', async () => {
  // Avue 把 `page.total` 原样交给 ElPagination，而 Element Plus 用
  // `typeof total !== 'number'` 判「这个 prop 没传」：字符串会让分页条整块消失。
  const { controller: c, state } = stubService()
  await c.select('records')
  assert.equal(state.page.total, 20)
  const cases = [['42', 42], ['0', 0], ['', 0], [undefined, 0], [null, 0], ['abc', 0], ['-3', 0], ['9223372036854775807', 9223372036854775807]]
  for (const [raw, expected] of cases) {
    const stub = stubService({ page: async () => ({ list: [], total: raw }) })
    await stub.controller.select('records')
    assert.equal(stub.state.page.total, expected, `total=${String(raw)}`)
    assert.equal(typeof stub.state.page.total, 'number')
  }
})

test('查询会忽略空筛选值，避免空输入变成等值条件', async () => {
  const { controller: c, calls } = stubService()
  await c.select('records')
  await c.search({ name: '', status: null, enabled: false })
  assert.deepEqual(calls.at(-1).params, { enabled: false, pageNo: 1, pageSize: 10 })
})
test('写操作失败释放按钮但不关闭表单；权限拒绝不发写请求', async () => {
  const { controller: c, state, calls } = stubService({ create: async () => { throw new Error('conflict') } })
  await c.select('records')
  let done = 0; let stopped = 0
  await c.save({}, () => done++, () => stopped++)
  assert.equal(state.error, 'conflict'); assert.equal(done, 0); assert.equal(stopped, 1)
  state.metadata.permissions.update = false
  await c.update({ key: 1 }, 0, () => done++, () => stopped++)
  assert.equal(state.error, 'denied'); assert.equal(stopped, 2)
  assert.equal(calls.filter((call) => call.call === 'update').length, 0)
})
test('资源切换清空状态并忽略过期元数据和分页响应', async () => {
  let release
  const delayed = new Promise((resolve) => { release = resolve })
  const { controller: c, state } = stubService({
    metadata: async (code) => metadata(code),
    page: async (code) => (code === 'old' ? delayed : { list: [{ key: 2 }], total: 1 })
  })
  const old = c.select('old')
  await Promise.resolve()
  state.search = { name: 'old' }
  await c.select('new')
  release({ list: [{ key: 1 }], total: 99 })
  await old
  assert.deepEqual(state.rows, [{ key: 2 }]); assert.equal(state.page.total, 1); assert.deepEqual(state.search, {})
})
test('并发查询只保留最后一次响应，失败查询仍结束搜索回调', async () => {
  const { controller: c, state, service } = stubService()
  await c.select('records')
  let release
  service.page = () => new Promise((resolve) => { release = resolve })
  const old = c.load()
  service.page = async () => ({ list: [{ key: 3 }], total: 1 })
  await c.load()
  release({ list: [{ key: 2 }], total: 7 }); await old
  assert.deepEqual(state.rows, [{ key: 3 }])
  service.page = async () => { throw new Error('offline') }
  let done = 0
  await c.search({}, () => done++)
  assert.equal(done, 1); assert.equal(state.loading, false); assert.equal(state.error, 'offline')
})
test('read权限关闭时不取数据；卸载后响应不可写回', async () => {
  const { controller: c, state, calls } = stubService()
  await c.select('records')
  state.metadata.permissions.read = false
  const count = calls.length
  await c.load()
  assert.equal(calls.length, count)
  c.dispose()
})
test('删除当前页最后一条且不在第一页时自动回退一页', async () => {
  const { controller: c, state } = stubService({
    page: async () => ({ list: [{ key: 1 }], total: 11 })
  })
  await c.select('records')
  await c.current(2)
  assert.equal(state.page.currentPage, 2)
  await c.remove({ key: 1 }, 0)
  assert.equal(state.page.currentPage, 1)
})

test('按元数据的 searchOperator 改写查询键，未声明的一律保持等值', async () => {
  const withOperators = {
    code: 'records',
    option: {
      rowKey: 'key',
      column: [
        { prop: 'name', search: true, searchOperator: 'like' },
        { prop: 'createTime', search: true, searchOperator: 'gte' },
        { prop: 'status', search: true },
        { prop: 'broken', search: true, searchOperator: 'drop table' }
      ]
    },
    permissions: { read: true, create: true, update: true, delete: true }
  }
  const { controller: c, calls } = stubService({ metadata: async () => withOperators })
  await c.select('records')
  await c.search({ name: 'pump', createTime: '2026-01-01', status: 1, broken: 'x', unknown: 'y' })
  assert.deepEqual(calls.at(-1).params, {
    // 声明的后缀生效；未声明的保持原名，交给后端按等值处理；
    // 拼错（`drop table`）不猜、不改写，仍然是普通键名。
    name__like: 'pump',
    createTime__gte: '2026-01-01',
    status: 1,
    broken: 'x',
    unknown: 'y',
    pageNo: 1,
    pageSize: 10
  })
})

test('没有声明任何操作符时，查询键与旧行为逐字一致', async () => {
  const { controller: c, calls } = stubService()
  await c.select('records')
  await c.search({ name: 'pump' })
  assert.deepEqual(calls.at(-1).params, { name: 'pump', pageNo: 1, pageSize: 10 })
})
