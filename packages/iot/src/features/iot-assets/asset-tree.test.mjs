import assert from 'node:assert/strict'
import test from 'node:test'
import {
  categoryIdsOf,
  categoryOptions,
  categoryScope,
  anchorMenuPosition,
  clampMenuPosition,
  deviceCountLabel,
  productCountLabel,
  sampleSummary,
  selectionWhenFiltered,
  deviceStatusTag,
  deviceQuery,
  formatSampleValue,
  nextProductSelection,
  productMenu,
  productNodes,
  resolveTargetProduct,
  productTree,
  sampleRows,
  toRows
} from './asset-tree.mjs'

const categories = [
  { id: 1, name: '电力', children: [{ id: 11, name: '电表', children: [{ id: 111, name: '三相表' }] }] },
  { id: 2, name: '网关', children: [] }
]
const products = [
  { id: 962000000001, name: '电力监测产品', categoryId: 111 },
  { id: 962000000002, name: '网关产品', categoryId: 2 },
  { id: 962000000003, name: 'ProtoForge modbus-tcp', categoryId: null },
  { id: 962000000004, name: '双分类产品', categoryId: 1, categoryIds: [2] }
]

test('toRows 规整分页行，缺失名称退回编号且保留编号精度', () => {
  assert.deepEqual(toRows([{ id: 962000000001, name: 'A' }, { id: 962000000002 }]), [
    { id: '962000000001', name: 'A' },
    { id: '962000000002', name: '962000000002' }
  ])
  assert.deepEqual(toRows(null), [])
})

test('categoryIdsOf 合并 categoryId 与 categoryIds 并去重', () => {
  assert.deepEqual(categoryIdsOf(products[3]), ['1', '2'])
  assert.deepEqual(categoryIdsOf(products[2]), [])
  assert.deepEqual(categoryIdsOf({ categoryIds: [3, '3', null] }), ['3'])
})

test('categoryScope 选中上级分类时包含全部子分类，未选中返回 null', () => {
  assert.deepEqual([...categoryScope(categories, 1)], ['1', '11', '111'])
  assert.deepEqual([...categoryScope(categories, 111)], ['111'])
  assert.equal(categoryScope(categories, ''), null)
  assert.equal(categoryScope(categories, undefined), null)
  // 分类树里不存在的编号仍然生效，避免筛选静默失效
  assert.deepEqual([...categoryScope(categories, 99)], ['99'])
})

test('productNodes 按分类范围与关键词筛选产品，无分类产品只在不筛分类时出现', () => {
  assert.deepEqual(productNodes(products).map((row) => row.id), [
    '962000000001',
    '962000000002',
    '962000000003',
    '962000000004'
  ])
  assert.deepEqual(
    productNodes(products, { categoryIds: categoryScope(categories, 1) }).map((row) => row.id),
    ['962000000001', '962000000004']
  )
  assert.deepEqual(productNodes(products, { categoryIds: categoryScope(categories, 2) }).map((row) => row.id), [
    '962000000002',
    '962000000004'
  ])
  assert.deepEqual(productNodes(products, { keyword: 'PROTOFORGE' }).map((row) => row.id), ['962000000003'])
  // 产品行只带自身字段：界面不出现 PROJECT/node_type 之类多余概念。
  assert.equal(productNodes(products)[0].nodeType, undefined)
})

test('deviceQuery 未选产品不发请求，设备分类和关键词只作为筛选参数', () => {
  assert.equal(deviceQuery({}), null)
  assert.equal(deviceQuery({ productId: '' }), null)
  assert.deepEqual(deviceQuery({ productId: 962000000001 }), {
    pageNo: 1,
    pageSize: 10,
    productId: '962000000001'
  })
  assert.deepEqual(deviceQuery({ productId: 'p1', categoryId: 11, keyword: ' 网关 ', status: 1, pageNo: 2 }), {
    pageNo: 2,
    pageSize: 10,
    productId: 'p1',
    deviceName: '网关',
    categoryId: '11',
    status: 1
  })
})

test('nextProductSelection 只在产品真正切换时清空右栏筛选', () => {
  const state = { productId: 'p1', deviceKeyword: '网关', deviceCategoryId: '9' }
  assert.deepEqual(nextProductSelection(state, 'p1'), state)
  assert.deepEqual(nextProductSelection(state, 'p2'), {
    productId: 'p2',
    deviceKeyword: '',
    deviceCategoryId: ''
  })
})

test('产品菜单只包含装配能力，编辑与删除常驻在节点上', () => {
  const commands = productMenu().map((item) => item.command)
  assert.deepEqual(commands, ['thing-model', 'assembly', 'read'])
  assert.ok(!commands.some((command) => command.includes('project')))
  // 编辑、删除是每个产品都会用到的基础动作：折叠进「更多」等于一天多点一层。
  assert.ok(!commands.includes('edit'), '编辑不该藏进「更多」')
  assert.ok(!commands.includes('delete'), '删除不该藏进「更多」')
})

test('新增设备的归属产品：显式编号优先，异常传参退回当前选中', () => {
  // 模板写成 @click="createDeviceUnderProduct" 会把 MouseEvent 当编号传进来，
  // 结果设备建好却归不到产品——这里把这条规则固化下来。
  assert.equal(resolveTargetProduct('p1', 'p2'), 'p1')
  assert.equal(resolveTargetProduct(7, 'p2'), '7')
  const event = { type: 'click', target: null }
  assert.equal(resolveTargetProduct(event, 'p2'), 'p2')
  assert.equal(resolveTargetProduct(undefined, 'p2'), 'p2')
  assert.equal(resolveTargetProduct('', 'p2'), 'p2')
  assert.equal(resolveTargetProduct(event, undefined), '')
  assert.equal(resolveTargetProduct('', ''), '')
})

test('新增设备只有设备栏一个入口，产品菜单不再重复提供', () => {
  // 重复入口会让人猜哪个才是正路；产品菜单只留产品自身能力。
  assert.ok(!productMenu().some((item) => item.command === 'create-device'))
  assert.ok(!productMenu().some((item) => item.label.includes('新增设备')))
})

test('sampleRows 保留坏质量与错误信息，坏质量不算通过', () => {
  const rows = sampleRows([
    { key: 'voltage_a', value: 104.25, quality: 'OK' },
    { key: 'current_a', value: null, quality: 'CONNECTION_ERROR', error: '连接超时' }
  ])
  assert.equal(rows[0].ok, true)
  assert.equal(rows[0].value, '104.25')
  assert.equal(rows[1].ok, false)
  assert.equal(rows[1].value, '-')
  assert.equal(rows[1].error, '连接超时')
  assert.deepEqual(sampleRows(undefined), [])
})

test('formatSampleValue 对象转 JSON，空值显示为短横线', () => {
  assert.equal(formatSampleValue({ a: 1 }), '{"a":1}')
  assert.equal(formatSampleValue(false), 'false')
  assert.equal(formatSampleValue(null), '-')
})

test('categoryOptions 摊平分类并缩进，编号统一为字符串', () => {
  assert.deepEqual(categoryOptions(categories), [
    { value: '1', label: '电力', name: '电力' },
    { value: '11', label: '　电表', name: '电表' },
    { value: '111', label: '　　三相表', name: '三相表' },
    { value: '2', label: '网关', name: '网关' }
  ])
  assert.deepEqual(categoryOptions(undefined), [])
})

test('productTree 与筛选一致：分类只决定可见产品，节点不带分类层级', () => {
  const tree = productTree(products, { categoryIds: categoryScope(categories, 2) })
  assert.deepEqual(tree.map((row) => row.id), ['962000000002', '962000000004'])
  // 树节点就是产品本身：没有分类层级、没有 PROJECT/node_type 标签。
  assert.ok(tree.every((node) => node.nodeType === undefined && node.children === undefined))
})

test('deviceStatusTag 只区分启用与停用，未知状态不显示文案', () => {
  assert.deepEqual(deviceStatusTag(1), { text: '启用', type: 'success' })
  assert.deepEqual(deviceStatusTag('0'), { text: '停用', type: 'info' })
  assert.deepEqual(deviceStatusTag(undefined), { text: '', type: 'info' })
})

test('clampMenuPosition 把菜单收回视口内，右下角也不会溢出', () => {
  // 正常位置不动。
  assert.deepEqual(
    clampMenuPosition({ x: 100, y: 100, width: 140, height: 206, viewportWidth: 1600, viewportHeight: 1000 }),
    { left: 100, top: 100 }
  )
  // 贴近右边与底边：左上角被回收到能完整显示菜单的位置。
  assert.deepEqual(
    clampMenuPosition({ x: 1590, y: 990, width: 140, height: 206, viewportWidth: 1600, viewportHeight: 1000 }),
    { left: 1452, top: 786 }
  )
  // 菜单比视口还大时贴住左上安全边距，不出现负坐标。
  assert.deepEqual(
    clampMenuPosition({ x: 10, y: 10, width: 2000, height: 2000, viewportWidth: 800, viewportHeight: 600 }),
    { left: 8, top: 8 }
  )
})

test('anchorMenuPosition 跟着锚点走，滚出可见区域才收起', () => {
  const size = { width: 140, height: 206 }
  const clip = { left: 0, top: 100, right: 340, bottom: 700 }
  // 锚点在可见区域内：按元素矩形 + 偏移算落点。
  assert.deepEqual(
    anchorMenuPosition({
      rect: { left: 100, top: 200 },
      offset: { x: 120, y: 10 },
      size,
      clip,
      viewportWidth: 1600,
      viewportHeight: 1000
    }),
    { left: 220, top: 210 }
  )
  // 同一锚点滚到视口底部：仍然可见，但菜单被收进视口内（末项点得到）。
  assert.deepEqual(
    anchorMenuPosition({
      rect: { left: 100, top: 880 },
      offset: { x: 0, y: 0 },
      size,
      clip: { left: 0, top: 100, right: 340, bottom: 980 },
      viewportWidth: 1600,
      viewportHeight: 1000
    }),
    { left: 100, top: 786 }
  )
  // 锚点被滚出滚动容器：返回 null，调用方收起菜单。
  assert.equal(
    anchorMenuPosition({
      rect: { left: 100, top: 80 },
      size,
      clip,
      viewportWidth: 1600,
      viewportHeight: 1000
    }),
    null
  )
  assert.equal(anchorMenuPosition({ size, clip, viewportWidth: 100, viewportHeight: 100 }), null)
})

test('selectionWhenFiltered 只在该产品真的不存在时丢弃选中', () => {
  // 关键词把树筛空了，但产品还在：保留选中，右栏不该被清空。
  assert.equal(selectionWhenFiltered(products, '962000000001'), '962000000001')
  // 产品已被删除：丢弃选中。
  assert.equal(selectionWhenFiltered(products, '999'), '')
  assert.equal(selectionWhenFiltered(products, ''), '')
  assert.equal(selectionWhenFiltered(null, '962000000001'), '')
})

test('productCountLabel 在筛选时显示命中/全部，未筛选只显示总数', () => {
  assert.equal(productCountLabel(24, 24), '24 个产品')
  assert.equal(productCountLabel(3, 24), '3 / 24')
  assert.equal(productCountLabel(0, 0), '')
})

test('deviceCountLabel 只在有设备时给出数量', () => {
  assert.equal(deviceCountLabel(3), '共 3 台')
  assert.equal(deviceCountLabel(0), '')
  assert.equal(deviceCountLabel(undefined), '')
})

test('sampleSummary 全部正常不制造噪音，异常时点名点位', () => {
  assert.deepEqual(sampleSummary([]), { type: 'info', text: '' })
  assert.deepEqual(sampleSummary([{ key: 'a', ok: true }, { key: 'b', ok: true }]), {
    type: 'success',
    text: '2 个点位全部正常'
  })
  const failed = sampleSummary([
    { key: 'voltage_a', ok: true },
    { key: 'current_a', ok: false }
  ])
  assert.equal(failed.type, 'error')
  assert.ok(failed.text.includes('current_a'))
  // 超过 3 个异常时给出总数，但不把整串点位名铺满。
  const many = sampleSummary(
    ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, ok: false }))
  )
  assert.ok(many.text.includes('等 5 个'))
})
