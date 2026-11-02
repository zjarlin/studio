import assert from 'node:assert/strict'
import test from 'node:test'
import {
  categoryIdsOf,
  categoryTreeOptions,
  categoryScope,
  deviceCountLabel,
  productCountLabel,
  selectionWhenFiltered,
  deviceStatusTag,
  deviceQuery,
  nextProductSelection,
  productNodes,
  resolveTargetProduct,
  productTree,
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

test('categoryTreeOptions 保留层级交给级联器，编号统一为字符串', () => {
  // 有子分类才带 children：级联器据此判断能不能继续展开下一级。
  assert.deepEqual(categoryTreeOptions(categories), [
    {
      value: '1',
      label: '电力',
      children: [{ value: '11', label: '电表', children: [{ value: '111', label: '三相表' }] }]
    },
    // 空 children 数组不保留，否则级联器会把「网关」画成还能展开的父级。
    { value: '2', label: '网关' }
  ])
  assert.deepEqual(categoryTreeOptions(undefined), [])
  // 缺 id 的脏数据直接丢掉，避免级联器出现选不中的空节点。
  assert.deepEqual(categoryTreeOptions([{ name: '无编号' }, null, { id: 3 }]), [
    { value: '3', label: '3' }
  ])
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
