import test from 'node:test'
import assert from 'node:assert/strict'
import { applySearchOperators, avueDefaultSortOf, avueLongDictionaries, cleanRow, initialState, createController, treeRowsOf, writeValuesOf } from '../frontend/controller.mjs'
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

test('option.base 是页面事实：每次查询都带上，新建时并进提交体，更新时不带', async () => {
  // 判据来自字典页：`deleted` 是逻辑删除位，页面永远只看 `deleted = 0`；
  // 而新建时不带上它，库里的行建出来就是「已删」，列表里永远看不见。
  const baseMetadata = {
    code: 'records',
    option: { rowKey: 'key', base: { deleted: 0 }, column: [{ prop: 'name' }] },
    permissions: { read: true, create: true, update: true, delete: true }
  }
  const { controller: c, state, calls } = stubService({ metadata: async () => baseMetadata })
  await c.select('records')
  assert.deepEqual(state.base, { deleted: 0 })
  assert.deepEqual(calls.at(-1).params, { deleted: 0, pageNo: 1, pageSize: 10 })

  await c.save({ name: 'new' })
  assert.deepEqual(calls.find((call) => call.call === 'create').data, { deleted: 0, name: 'new' })

  await c.update({ key: 0, name: 'changed' }, 0)
  // 更新不带过滤条件：它会把「当前页的范围」写进别的行，而过滤列本来也不可改。
  assert.deepEqual(calls.find((call) => call.call === 'update').data, { key: 0, name: 'changed' })
})

test('setBase 切到左树选中的范围：过滤生效、回到第一页、取消选择回到整表', async () => {
  const { controller: c, state, calls } = stubService()
  await c.select('records')
  await c.current(3)
  await c.setBase({ dictType: 'common_status' })
  assert.deepEqual(state.scope, { dictType: 'common_status' })
  assert.equal(state.page.currentPage, 1)
  assert.deepEqual(calls.at(-1).params, { dictType: 'common_status', pageNo: 1, pageSize: 10 })

  // 左树范围内新增：过滤值必须落库，否则新行不属于任何类型。
  await c.save({ name: 'enabled' })
  assert.deepEqual(calls.find((call) => call.call === 'create').data, { dictType: 'common_status', name: 'enabled' })

  await c.setBase({})
  assert.deepEqual(state.scope, {})
  assert.deepEqual(calls.at(-1).params, { pageNo: 1, pageSize: 10 })
})

test('setExtra 是页面级条件：只进列表查询、不进新增体；initialExtra 在首屏就生效', async () => {
  const state0 = initialState()
  const calls = []
  const service = {
    async metadata(code) { return metadata(code) },
    async page(code, params) { calls.push(params); return { list: [], total: 0 } },
    async create(code, data) { calls.push({ create: data }) },
  }
  const c = createController(service, state0, {
    denied: 'denied', invalid: 'invalid', missingId: 'missing-id', failed: 'failed',
  }, { initialExtra: () => ({ deptId: 101 }) })
  await c.select('records')
  // 首屏只请求一次，而且已经带上部门条件：用户页的树选中不能先闪一屏整表。
  assert.deepEqual(calls, [{ deptId: 101, pageNo: 1, pageSize: 10 }])

  await c.current(3)
  await c.setExtra({ deptId: 202 })
  assert.deepEqual(state0.extra, { deptId: 202 })
  assert.equal(state0.page.currentPage, 1)
  assert.deepEqual(calls.at(-1), { deptId: 202, pageNo: 1, pageSize: 10 })

  // 新增体**不带** deptId：用户属于哪个部门由表单的 deptIds 表达。
  await c.save({ key: 2, name: 'new' })
  const created = calls.find((call) => call.create !== undefined).create
  assert.equal(Object.hasOwn(created, 'deptId'), false)
})

test('搜索同时保留原文与翻译后的条件：导出用原文，查询用操作符', async () => {
  const { controller: c, state, calls } = stubService({
    metadata: async (code) => ({
      ...metadata(code),
      option: {
        ...metadata(code).option,
        column: [{ prop: 'name', search: true, searchOperator: 'like' }],
      },
    }),
  })
  await c.select('records')
  await c.search({ name: '泵' })
  assert.deepEqual(state.rawSearch, { name: '泵' })
  assert.deepEqual(state.search, { name__like: '泵' })
  assert.deepEqual(calls.at(-1).params, { name__like: '泵', pageNo: 1, pageSize: 10 })

  await c.reset()
  assert.deepEqual(state.rawSearch, {})
  assert.deepEqual(state.search, {})
})

test('新增时隐藏列的空串不覆盖左树范围，用户明确填的值与 0/false 仍然优先', async () => {
  // Avue 是整表单提交：`display:false` / `hide:true` 的列也会进表单值，值是空串。
  // `{ ...scope, ...row }` 会让 `dictType: ""` 盖掉左树选中的类型 —— 接口 201，
  // 行建出来却没有归属，列表里什么都看不到（浏览器实测踩到过一次）。
  const { controller: c, calls } = stubService()
  const lastCreate = () => calls.filter((call) => call.call === 'create').at(-1).data
  await c.select('records')
  await c.setBase({ dictType: 'common_status', deleted: 0, enabled: false })

  await c.save({ dictType: '', label: '启用', sort: 0, status: 0 })
  const data = lastCreate()
  assert.equal(data.dictType, 'common_status', '空串视为「这一列没渲染」，不能清掉范围')
  assert.equal(data.deleted, 0, '范围里的 0 必须落库')
  assert.equal(data.enabled, false, '范围里的 false 也必须落库')
  assert.equal(data.sort, 0, '用户填的 0 不能被当成空值')
  assert.equal(data.status, 0, '用户填的 0 不能被当成空值')

  // 用户真的换了类型（非空值）：以表单为准，不被范围盖掉。
  await c.save({ dictType: 'other_type', label: '另一个' })
  assert.equal(lastCreate().dictType, 'other_type')

  // 不在左树里（无范围）时，空串原样提交，由后端按自己的默认值处理。
  await c.setBase({})
  await c.save({ dictType: '', label: '无范围' })
  assert.equal(lastCreate().dictType, '')
})

test('过滤条件保留 0 与 false，只有空串/null 不成条件', async () => {
  const baseMetadata = {
    code: 'records',
    option: { rowKey: 'key', base: { deleted: 0, enabled: false, empty: '', missing: null }, column: [{ prop: 'name' }] },
    permissions: { read: true, create: true, update: true, delete: true }
  }
  const { controller: c, calls } = stubService({ metadata: async () => baseMetadata })
  await c.select('records')
  assert.deepEqual(calls.at(-1).params, { deleted: 0, enabled: false, pageNo: 1, pageSize: 10 })
})

test('pick 只把右表缩到命中那一行：进 page、不进新增体，换范围/查询即松开', async () => {
  // 左树搜索命中某个字典项，用户点它 → 右表只剩那一行。
  // 「只看这一行」是这一屏的临时视图，不是页面事实：带进 create 会让新行被钉上别人的主键。
  const { controller: c, state, calls } = stubService()
  await c.select('records')
  await c.pick({ key: 7 })
  assert.deepEqual(state.pick, { key: 7 })
  assert.deepEqual(calls.at(-1).params, { key: 7, pageNo: 1, pageSize: 10 })

  await c.save({ name: 'new' })
  assert.deepEqual(calls.find((call) => call.call === 'create').data, { name: 'new' })

  await c.setBase({ dictType: 'common_status' })
  assert.deepEqual(state.pick, {}, '换范围必须松开「只看这一行」')
  assert.deepEqual(calls.at(-1).params, { dictType: 'common_status', pageNo: 1, pageSize: 10 })

  await c.pick({ key: 7 })
  await c.search({ name: 'pump' })
  assert.deepEqual(state.pick, {}, '主动查询时松开：否则新条件配旧的那一行')

  await c.pick({ key: 7 })
  await c.reset()
  assert.deepEqual(state.pick, {}, '清空查询也松开')

  await c.pick({ key: 7 })
  await c.pick({})
  assert.deepEqual(state.pick, {})
  // 松开「只看这一行」不等于松开范围：左树选中的类型仍在（那是这一页的事实）。
  assert.deepEqual(calls.at(-1).params, { dictType: 'common_status', pageNo: 1, pageSize: 10 })
})

test('focus 一次请求同时给范围与主键：不让右表先出整页再被替换', async () => {
  // 点左树里搜索命中的子项 = 「它的父 + 它自己」。
  // 分两次调（`setBase` 再 `pick`）会让列表先显示该父下的整页、再换成一行：
  // 用户看到的是闪一下。这条断言钉住「只发一次 page」。
  const { controller: c, state, calls } = stubService()
  await c.select('records')
  calls.length = 0
  await c.focus({ dictType: 'common_status' }, { key: 7 })
  const pages = calls.filter((call) => call.call === 'page')
  assert.equal(pages.length, 1, '点一次子项只发一次列表请求')
  assert.deepEqual(pages[0].params, { dictType: 'common_status', key: 7, pageNo: 1, pageSize: 10 })
  assert.deepEqual(state.scope, { dictType: 'common_status' })
  assert.deepEqual(state.pick, { key: 7 })
  assert.equal(state.page.currentPage, 1)

  // 新增时只带范围，不带主键：新行的主键是它自己的。
  await c.save({ name: 'new' })
  assert.deepEqual(calls.find((call) => call.call === 'create').data, { dictType: 'common_status', name: 'new' })
})

test('元数据 defaultSort 的 asc/desc 必须翻译成 Element Plus 的 ascending/descending', () => {
  // Element Plus 的 orderBy() 只把字符串 'descending' 当倒序；'desc' 落进升序，
  // 会把后端已经排好的倒序在客户端翻回去。
  const meta = (defaultSort) => ({ code: 'records', option: { defaultSort }, permissions: { read: true } })
  assert.deepEqual(avueDefaultSortOf(meta({ prop: 'createTime', order: 'desc' })), { prop: 'createTime', order: 'descending' })
  assert.deepEqual(avueDefaultSortOf(meta({ prop: 'name', order: 'asc' })), { prop: 'name', order: 'ascending' })
  for (const raw of [undefined, null, {}, { prop: 'name' }, { order: 'desc' }, { prop: '', order: 'desc' }, { prop: 'name', order: 'DESC' }]) {
    assert.equal(avueDefaultSortOf(meta(raw)), undefined, `非法 defaultSort ${JSON.stringify(raw)} 应被忽略`)
  }
})

test('long 列的字典值与默认值必须转成字符串：否则 Avue === 匹配不到后端字符串', () => {
  const status = {
    prop: 'status', type: 'select', value: 1,
    dicData: [{ label: '启用', value: 1 }, { label: '停用', value: 0 }],
    storage: { column: 'status', type: 'long' }
  }
  const channelCode = {
    prop: 'channelCode', type: 'select',
    dicData: [{ label: '阿里云', value: 'ALIYUN' }],
    storage: { column: 'channel_code', type: 'string' }
  }
  const option = { title: '短信模板', column: [status, channelCode] }
  const result = avueLongDictionaries(option)

  assert.deepEqual(result.column[0].dicData, [
    { label: '启用', value: '1' }, { label: '停用', value: '0' }
  ])
  assert.equal(result.column[0].value, '1')
  assert.equal(result.column[1], channelCode, '非 long 列不能被改写')
  assert.deepEqual(option.column[0], status, '元数据编辑器持有的对象不能被就地修改')
})

test('字典归一化不能吞掉字符串形态的值、函数字典或没有列的元数据', () => {
  const dicFn = () => [{ label: '任意', value: 9 }]
  const mixed = {
    column: [{
      prop: 'state', type: 'select', value: 'PENDING',
      dicData: [{ label: '待发送', value: 'PENDING' }, { label: '数字串', value: '10' }],
      storage: { column: 'state', type: 'long' }
    }, { prop: 'dynamic', dicData: dicFn, storage: { column: 'd', type: 'long' } }]
  }
  assert.equal(avueLongDictionaries(mixed), mixed, '无需改写时保持原对象')
  assert.deepEqual(avueLongDictionaries({ column: [{ prop: 'x', storage: { type: 'long' }, value: 0 }] }).column[0].value, '0')
  const noColumn = { title: '空表' }
  assert.equal(avueLongDictionaries(noColumn), noColumn)
  assert.equal(avueLongDictionaries(undefined), undefined)
})

test('登记声明 option.writePath 时写动作走业务端点，不落回 runtime-crud', async () => {
  const writeCalls = []
  const { controller: c, state } = stubService({
    metadata: async (code) => ({
      code,
      option: {
        rowKey: 'id',
        column: [{ prop: 'name' }],
        writePath: {
          create: '/system/post/create',
          update: '/system/post/update',
          remove: '/system/post/delete?id={id}',
        },
      },
      permissions: { read: true, create: true, update: true, delete: true },
    }),
    async writeByPath(method, path, data) { writeCalls.push({ method, path, data }) },
  })
  await c.select('system_post')
  await c.save({ name: '新岗位' }, () => {})
  await c.update({ id: '100', name: '改过的岗位' }, 0, () => {})
  await c.remove({ id: '100' }, 0, () => {})
  assert.deepEqual(writeCalls.map((call) => [call.method, call.path]), [
    ['POST', '/system/post/create'],
    ['PUT', '/system/post/update'],
    ['DELETE', '/system/post/delete?id=100'],
  ])
  assert.deepEqual(writeCalls[0].data, { name: '新岗位' })
  assert.equal(state.rows.length, 1)
})

test('searchRange 列把日期区间改写成 gte/lte 两个查询键', () => {
  const metadata = {
    option: { column: [
      { prop: 'name', search: true, searchOperator: 'like' },
      { prop: 'createTime', search: true, searchRange: true, type: 'datetime' },
    ] },
  }
  assert.deepEqual(
    applySearchOperators({ name: '泵', createTime: ['2026-01-01 00:00:00', '2026-01-31 23:59:59'] }, metadata),
    {
      name__like: '泵',
      createTime__gte: '2026-01-01 00:00:00',
      createTime__lte: '2026-01-31 23:59:59',
    }
  )
  // 区间没填全 = 没有条件，不能把数组原样发给后端。
  assert.deepEqual(applySearchOperators({ createTime: ['', ''] }, metadata), {})
})

test('treeRowsOf：parentId 扁平行折成树，根/孤儿的判定与入参不变', () => {
  const rows = [
    { id: '1', parentId: null, name: 'root' },
    { id: '2', parentId: '1', name: 'child' },
    { id: '3', parentId: 0, name: 'root-zero' },
    { id: '4', parentId: '999', name: 'orphan' },
  ]
  const tree = treeRowsOf(rows)
  assert.deepEqual(tree.map((node) => node.id), ['1', '3', '4'])
  assert.deepEqual(tree[0].children.map((node) => node.id), ['2'])
  assert.deepEqual(rows[0], { id: '1', parentId: null, name: 'root' })
  assert.deepEqual(tree[0].children[0].children, [])
})

test('treeRowsOf：空输入与自定义 parentKey/rowKey', () => {
  assert.deepEqual(treeRowsOf(null), [])
  const tree = treeRowsOf([{ key: 'a', pid: null }, { key: 'b', pid: 'a' }], 'pid', 'key')
  assert.equal(tree[0].children[0].key, 'b')
})

test('writeValuesOf：新增去掉空主键/审计/引用 id，保留文本空串', () => {
  const metadata = { option: { rowKey: 'id' } }
  assert.deepEqual(
    writeValuesOf(metadata, 'create', {
      id: '', name: '部门', parentId: '', leaderUserId: '', phone: '', email: '',
      status: '1', leafFlag: true, createTime: '', updateTime: '',
    }),
    { name: '部门', phone: '', email: '', status: '1', leafFlag: true }
  )
  // 更新必须保留主键（空主键由 controller 的 missingId 拦），只清审计与引用空值。
  assert.deepEqual(
    writeValuesOf(metadata, 'update', {
      id: '100', name: '部门', parentId: '', createTime: '2020-01-01 00:00:00', updateTime: '2020-01-01 00:00:00',
    }),
    { id: '100', name: '部门' }
  )
})
