import test from 'node:test'
import assert from 'node:assert/strict'
import { assetQuery, compactQuery, sameQuery } from '../frontend/workspace/query-sync.mjs'
import { resolveTool } from '../frontend/workspace/tool-route.mjs'

const drawing = { id: 'v_1', editor: 'drawing' }
const dashboard = { id: 'd_1', editor: 'dashboard' }

test('画面只写 view，旧大屏资产不再生成编辑入口', () => {
  assert.deepEqual(assetQuery(drawing), { view: 'v_1' })
  assert.deepEqual(assetQuery(dashboard), {})
})

test('没有选中资产时不写参数', () => {
  assert.deepEqual(assetQuery(undefined), {})
  assert.deepEqual(assetQuery({ id: '', editor: 'drawing' }), {})
})

test('空值参数被裁掉', () => {
  assert.deepEqual(compactQuery({ a: '1', b: undefined, c: '', d: null }), { a: '1' })
})

test('参数等价判定忽略空值与顺序', () => {
  assert.equal(sameQuery({ a: '1', b: '' }, { b: undefined, a: '1' }), true)
  assert.equal(sameQuery({ a: '1' }, { a: '2' }), false)
  assert.equal(sameQuery({ a: '1' }, { a: '1', b: '2' }), false)
})

test('旧大屏深链接回到画面并清掉 dash', () => {
  const old = { tool: 'dashboards', dash: 'd_1', mode: 'edit' }
  const query = compactQuery({
    ...old,
    ...resolveTool(old.tool),
    dash: undefined,
    ...assetQuery(drawing)
  })
  assert.deepEqual(query, { tool: 'drawing', mode: 'edit', view: 'v_1' })
})
