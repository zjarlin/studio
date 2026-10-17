import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_WIDGET_CODES,
  PAGE_WIDGET_DEFINITIONS,
  formDefaults,
  formValuesFromRow,
  normalizeFormValues,
  validateFormValues,
  normalizeQuery,
  normalizePageNo,
  normalizePageSize,
  pageSummary,
  normalizeCategoryNodes,
  filterCategoryNodes,
  normalizeRows,
  normalizePagePayload,
  resolvePageSource,
  buildPageRequest,
  resolveQueryFields,
  resolveColumns,
  resolveRowActions,
  resolveTreeNodes,
  normalizeQueryFields,
  normalizeColumns,
  normalizeActions,
  resolveNavigateQuery,
  resolveActionRequestData,
  resolveFormConfig,
  normalizeTreeItems,
  buildTreeFromItems
} from './page-widgets.mjs'

test('normalizeQuery 只保留来源字段并归一化分页', () => {
  const query = normalizeQuery('product', {
    name: ' 泵  ',
    manufacturer: '   ',
    hacker: 'x',
    pageNo: -3,
    pageSize: 9999
  })
  assert.equal(query.name, '泵')
  assert.equal(query.manufacturer, undefined)
  assert.equal(query.hacker, undefined)
  assert.equal(query.pageNo, 1)
  assert.equal(query.pageSize, 200)
})

test('normalizeQuery 拒绝未知来源', () => {
  assert.throws(() => normalizeQuery('unknown', {}))
})

test('pageSummary 分页越界夹取', () => {
  assert.deepEqual(pageSummary(22, 1, 10), { total: 22, pages: 3, pageNo: 1, pageSize: 10, from: 1, to: 10 })
  assert.equal(pageSummary(5, 9, 10).pageNo, 1)
  assert.equal(pageSummary(0, 1, 10).from, 0)
  assert.equal(pageSummary(0, 1, 10).to, 0)
})

test('分类树归一化与关键词筛选', () => {
  const nodes = normalizeCategoryNodes([
    { id: 'a', name: '水泵', childList: [{ value: 2, name: '离心泵' }] },
    { id: 'b', name: '阀门' }
  ])
  assert.equal(nodes[0].label, '水泵')
  assert.equal(nodes[0].children[0].id, 2)
  assert.equal(nodes[0].children[0].label, '离心泵')
  const filtered = filterCategoryNodes(nodes, '离心')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].children[0].label, '离心泵')
})

test('表格行归一化取路径并携带 id', () => {
  const rows = normalizeRows('product', [
    { id: 1, name: '泵', productKey: 'p1', manufacturer: '厂' },
    { id: 2, name: '阀', productKey: 'p2' }
  ])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, '泵')
  assert.equal(rows[1].productKey, 'p2')
})

test('normalizePagePayload 兼容多命名', () => {
  const one = normalizePagePayload('device', { list: [{ id: 1, name: 'd' }], total: 3 })
  assert.equal(one.rows.length, 1)
  assert.equal(one.total, 3)
  const two = normalizePagePayload('product', { records: [], totalCount: 0 })
  assert.equal(two.total, 0)
})

test('buildPageRequest 组装控件到宿主的请求协议', () => {
  const request = buildPageRequest('node-1', 'product', 'query', { name: '泵', pageNo: 2 })
  assert.equal(request.nodeId, 'node-1')
  assert.equal(request.kind, 'query')
  assert.equal(request.params.source, 'product')
  assert.equal(request.params.name, '泵')
  assert.equal(request.params.pageNo, 2)
  assert.throws(() => buildPageRequest('n', 'product', 'bogus', {}))
})

test('表单值归一化只保留来源字段并转换数字', () => {
  const values = normalizeFormValues('device', { name: ' 污水泵 ', deviceKey: 'd1', status: '2', junk: 'x' })
  assert.deepEqual(values, { name: '污水泵', deviceKey: 'd1', status: 2, remark: '' })
})

test('表单校验覆盖必填、数字与长度', () => {
  assert.deepEqual(validateFormValues('product', { name: '泵', productKey: 'p1', state: 'abc' }), ['产品状态必须是数字'])
  assert.deepEqual(validateFormValues('product', { name: '', productKey: 'p1' }), ['产品名称不能为空'])
  assert.deepEqual(validateFormValues('device', { name: 'a'.repeat(65), deviceKey: 'd1' }), [
    '设备名称长度不能超过 64'
  ])
  assert.deepEqual(validateFormValues('device', { name: '泵', deviceKey: 'd1' }), [])
})

test('表单默认值与按行取值只包含声明字段', () => {
  assert.deepEqual(Object.keys(formDefaults('device')), ['name', 'deviceKey', 'status', 'remark'])
  assert.deepEqual(formValuesFromRow('device', { name: '泵', deviceKey: 'd1', other: 1 }), {
    name: '泵',
    deviceKey: 'd1',
    status: '',
    remark: ''
  })
})

test('页面控件定义与图元编码保持一致', () => {
  assert.deepEqual(
    PAGE_WIDGET_DEFINITIONS.map((item) => item.code),
    PAGE_WIDGET_CODES
  )
  for (const definition of PAGE_WIDGET_DEFINITIONS) {
    assert.ok(definition.parts.length > 0, definition.code + ' 缺少零件')
    assert.deepEqual(definition.ports, [])
  }
})

test('查询区域是按配置循环出来的字段，未配置才回落来源默认', () => {
  const fallback = resolveQueryFields('product', {})
  assert.deepEqual(
    fallback.map((field) => field.key),
    ['name', 'manufacturer', 'model']
  )
  const configured = resolveQueryFields('product', {
    queryFields: [
      { key: 'name', label: '名称', placeholder: '请输入名称' },
      { key: 'name', label: '重复项丢弃' },
      { key: '  ', label: '空键丢弃' },
      { key: 'state', label: '状态', type: 'select', options: [{ value: '1', label: '启用' }] },
      { key: 'model', label: '型号', type: 'select', options: [] }
    ]
  })
  assert.deepEqual(configured, [
    { key: 'name', label: '名称', placeholder: '请输入名称', type: 'text', options: [] },
    { key: 'state', label: '状态', placeholder: '', type: 'select', options: [{ value: '1', label: '启用' }] },
    // 下拉没有选项时回落文本，避免渲染空下拉。
    { key: 'model', label: '型号', placeholder: '', type: 'text', options: [] }
  ])
  assert.deepEqual(normalizeQueryFields('not-an-array'), [])
})

test('表格列由配置决定，未配置回落到来源默认列', () => {
  assert.deepEqual(
    resolveColumns('device', {}).map((column) => column.key),
    ['name', 'deviceKey', 'productName', 'deviceStatus', 'status']
  )
  assert.deepEqual(
    resolveColumns('device', {
      columns: [
        { key: 'name', label: '名称' },
        { key: 'deviceKey', label: '标识', width: 200 },
        { key: 'name', label: '重复列丢弃' },
        { key: 'product.name', label: '产品', width: -5 }
      ]
    }),
    [
      { key: 'name', label: '名称', width: 0 },
      { key: 'deviceKey', label: '标识', width: 200 },
      { key: 'product.name', label: '产品', width: 0 }
    ]
  )
  assert.deepEqual(normalizeColumns(undefined), [])
})

test('配置出来的列参与行归一化取值', () => {
  const columns = resolveColumns('product', { columns: [{ key: 'name' }, { key: 'manufacturer' }] })
  const rows = normalizeRows('product', [{ id: 1, name: '泵', manufacturer: '厂', model: '不应出现' }], columns)
  assert.equal(rows[0].name, '泵')
  assert.equal(rows[0].manufacturer, '厂')
  assert.equal(rows[0].model, undefined)
})

test('列定义键名不同不会把整表渲染成空单元格', () => {
  // 展示层传进来的可能是 { prop } 形式；归一化后为空必须回落来源默认列，而不是产出空行。
  const hostRows = normalizeRows('product', [
    { id: 1, name: '立式泵', productKey: 'p1', model: 'A1', manufacturer: '厂A', state: 1 }
  ])
  const displayColumns = [{ prop: 'name', label: '产品名称' }, { prop: 'productKey', label: '产品标识' }]
  const rows = normalizeRows('product', hostRows, displayColumns)
  assert.equal(rows[0].name, '立式泵')
  assert.equal(rows[0].productKey, 'p1')
})

test('行内动作按配置归一化，未配置不产生操作列', () => {
  assert.deepEqual(resolveRowActions({}), [])
  assert.deepEqual(
    resolveRowActions({ actions: [{ action: 'edit', label: '编辑' }, { action: 'edit' }, { label: '无动作名丢弃' }] }),
    [{ action: 'edit', label: '编辑' }]
  )
  assert.deepEqual(normalizeActions({}), [])
})

test('左侧树按配置组装层级，父缺失或成环上提为根', () => {
  const items = normalizeTreeItems([
    { id: 'a', label: '钢化炉' },
    { id: 'b', label: '均质炉', parentId: 'a' },
    { id: 'b', label: '重复标识丢弃' },
    { id: 'c', label: '孤儿节点', parentId: 'missing' },
    { parentId: 'a' },
    { id: 'd', label: '自引用', parentId: 'd' }
  ])
  assert.deepEqual(items, [
    { id: 'a', label: '钢化炉', parentId: '' },
    { id: 'b', label: '均质炉', parentId: 'a' },
    { id: 'c', label: '孤儿节点', parentId: 'missing' },
    { id: 'd', label: '自引用', parentId: 'd' }
  ])
  const tree = buildTreeFromItems(items)
  // 根节点：a；孤儿、自引用上提为根，不丢配置项。
  assert.deepEqual(
    tree.map((node) => node.id),
    ['a', 'c', 'd']
  )
  assert.deepEqual(tree[0].children.map((node) => node.id), ['b'])
  // 配置了树数据就用配置，没配置交给宿主取数。
  assert.deepEqual(resolveTreeNodes({}), [])
  assert.equal(resolveTreeNodes({ tree: [{ id: 'x', label: 'X' }] })[0].label, 'X')
})

test('配置出来的查询字段可以提交给宿主', () => {
  const request = buildPageRequest(
    'node-1',
    'product',
    'query',
    { name: '泵', custom: 'v1', pageNo: 2 },
    { queryFields: [{ key: 'name' }, { key: 'custom' }] }
  )
  assert.equal(request.params.name, '泵')
  assert.equal(request.params.custom, 'v1')
  assert.equal(request.params.pageNo, 2)
  // 未配置的字段仍然被丢弃，避免脏参数打到接口上。
  assert.equal(request.params.hacker, undefined)
  // 不在配置里的字段（含未配置查询条件时的自定义字段）不会进入请求参数。
  assert.equal(
    buildPageRequest('n', 'product', 'query', { hacker: 'x' }, { queryFields: [{ key: 'name' }] }).params.hacker,
    undefined
  )
})

test('行内动作可以声明导航，查询参数按行数据解析', () => {
  const actions = normalizeActions([
    { action: 'openDetail', label: '查看', navigate: { path: '/views/Fault/faultList/detail', query: { id: 'row.id' } } }
  ])
  assert.deepEqual(actions[0], {
    action: 'openDetail',
    label: '查看',
    navigate: { path: '/views/Fault/faultList/detail', query: { id: 'row.id' } }
  })
  assert.deepEqual(resolveNavigateQuery(actions[0].navigate, { id: 7 }), { id: 7 })
  assert.deepEqual(resolveNavigateQuery(actions[0].navigate, {}), {})
})

test('资产自描述来源：页面形态由资产决定，不再只认内置 product/device', () => {
  const config = {
    source: 'notice',
    sourceDescriptor: {
      label: '公告',
      listTitle: '通知公告',
      queryFields: [{ key: 'title', label: '公告标题' }],
      columns: [
        { key: 'title', label: '公告标题' },
        { key: 'createTime', label: '创建时间', width: 200 }
      ],
      fields: [{ key: 'title', label: '公告标题', required: true, maxLength: 64 }]
    }
  }

  // 控件内置来源里没有 notice，但资产声明了来源描述，因此可正常解析。
  assert.deepEqual(resolveQueryFields('notice', config).map((f) => f.key), ['title'])
  assert.deepEqual(resolveColumns('notice', config).map((c) => c.key), ['title', 'createTime'])

  const rows = normalizeRows('notice', [{ title: '维护通知', createTime: '2026-10-18' }], resolveColumns('notice', config), config)
  assert.equal(rows[0].title, '维护通知')

  const payload = normalizePagePayload('notice', { list: [{ title: 'A' }], total: 1 }, resolveColumns('notice', config), config)
  assert.equal(payload.total, 1)
  assert.equal(payload.rows[0].title, 'A')

  // 表单字段同样来自资产声明：必填校验按资产定义执行。
  assert.deepEqual(formDefaults('notice', config), { title: '' })
  assert.deepEqual(validateFormValues('notice', { title: '' }, config), ['公告标题不能为空'])
})

test('资产未声明的来源仍然报错，避免静默取到错误数据', () => {
  assert.throws(() => resolvePageSource('unknown-source'))
  assert.throws(() => resolvePageSource('unknown-source', { sourceDescriptor: {} }))
})

test('行内动作可以声明写请求，数据体按行数据与用户输入解析', () => {
  const actions = normalizeActions([
    {
      action: 'process',
      label: '处理',
      confirm: '请输入处理说明',
      request: {
        url: '/iot/fault-alarm/process',
        method: 'post',
        data: { id: 'row.id', processDescription: 'input' }
      }
    },
    { action: 'openDetail', label: '查看' }
  ])

  assert.equal(actions[0].confirm, '请输入处理说明')
  assert.equal(actions[0].request.url, '/iot/fault-alarm/process')
  assert.deepEqual(resolveActionRequestData(actions[0].request, { id: 7 }, '已恢复'), {
    id: 7,
    processDescription: '已恢复'
  })
  // 取不到的键不发给后端；无 request 的动作保持纯跳转。
  assert.deepEqual(resolveActionRequestData(actions[0].request, {}, ''), {})
  assert.equal(actions[1].request, undefined)
})

test('表单字段取自表单节点声明，而不是触发动作的表格节点', () => {
  const nodes = [
    {
      id: 'table',
      symbol: 'page-asset-table',
      config: {
        source: 'product',
        // 表格只声明列（怎么展示），不应决定表单字段。
        columns: [{ key: 'name', label: '产品名称' }]
      }
    },
    {
      id: 'form',
      symbol: 'page-asset-form',
      config: {
        source: 'product',
        sourceDescriptor: {
          label: '产品',
          fields: [{ key: 'name', label: '产品名称', required: true, maxLength: 64 }]
        }
      }
    }
  ]

  const config = resolveFormConfig(nodes, 'product', 'table')

  // 返回的是表单节点的原始配置：字段描述在其中，由 resolvePageSource 归一化后消费。
  assert.deepEqual(resolvePageSource('product', config).fields.map((f) => f.key), ['name'])
  assert.deepEqual(formDefaults('product', config), { name: '' })
  assert.deepEqual(validateFormValues('product', { name: '' }, config), ['产品名称不能为空'])
})

test('没有表单节点声明时回落到触发节点的配置', () => {
  const nodes = [
    { id: 'table', symbol: 'page-asset-table', config: { source: 'product', columns: [] } }
  ]

  const config = resolveFormConfig(nodes, 'product', 'table')

  assert.deepEqual(config, { source: 'product', columns: [] })
})

test('表单节点存在但未声明来源描述时回落到触发节点', () => {
  const nodes = [
    { id: 'table', symbol: 'page-asset-table', config: { source: 'product', columns: [{ key: 'name', label: 'N' }] } },
    { id: 'form', symbol: 'page-asset-form', config: { source: 'product' } }
  ]

  const config = resolveFormConfig(nodes, 'product', 'table')

  assert.deepEqual(config.columns, [{ key: 'name', label: 'N' }])
})

test('只认同一来源的表单节点', () => {
  const nodes = [
    { id: 'deviceForm', symbol: 'page-asset-form', config: { source: 'device', sourceDescriptor: { label: '设备', fields: [] } } },
    { id: 'table', symbol: 'page-asset-table', config: { source: 'product', columns: [] } }
  ]

  const config = resolveFormConfig(nodes, 'product', 'table')

  assert.deepEqual(config, { source: 'product', columns: [] })
})
