import test from 'node:test'
import assert from 'node:assert/strict'
import { assetQuery, compactQuery, sameQuery } from './query-sync.mjs'

const drawing = { id: 'v_1', editor: 'drawing' }
const dashboard = { id: 'd_1', editor: 'dashboard' }

test('大屏工具只写 dash，组态工具只写 view', () => {
  assert.deepEqual(assetQuery('dashboards', dashboard), { dash: 'd_1' })
  assert.deepEqual(assetQuery('dashboards', drawing), {})
  assert.deepEqual(assetQuery('drawing', drawing), { view: 'v_1' })
  assert.deepEqual(assetQuery('drawing', dashboard), {})
  assert.deepEqual(assetQuery('workshop', drawing), { view: 'v_1' })
})

test('没有选中资产时不写参数', () => {
  assert.deepEqual(assetQuery('dashboards', undefined), {})
  assert.deepEqual(assetQuery('drawing', { id: '', editor: 'drawing' }), {})
})

test('空值参数被裁掉', () => {
  assert.deepEqual(compactQuery({ a: '1', b: undefined, c: '', d: null }), { a: '1' })
})

test('参数等价判定忽略空值与顺序', () => {
  assert.equal(sameQuery({ a: '1', b: '' }, { b: undefined, a: '1' }), true)
  assert.equal(sameQuery({ a: '1' }, { a: '2' }), false)
  assert.equal(sameQuery({ a: '1' }, { a: '1', b: '2' }), false)
})

test('大屏空态链接不会再夹带组态画面', () => {
  // 回归：tool=dashboards 却带 view=<组态画面> 会让 applySnapshot 把工具改回 drawing。
  const query = { project: 'p', tool: 'dashboards', mode: 'edit', ...assetQuery('dashboards', drawing) }
  assert.equal(query.view, undefined)
  assert.equal(query.dash, undefined)
})
