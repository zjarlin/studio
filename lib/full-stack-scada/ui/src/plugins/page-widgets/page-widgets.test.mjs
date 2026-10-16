import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeQuery,
  normalizePageNo,
  normalizePageSize,
  pageSummary,
  normalizeCategoryNodes,
  filterCategoryNodes,
  normalizeRows,
  normalizePagePayload,
  resolvePageSource,
  buildPageRequest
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
