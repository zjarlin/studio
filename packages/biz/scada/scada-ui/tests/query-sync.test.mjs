import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetQuery,
  compactQuery,
  missingRequestedView,
  resolveSceneView,
  sameQuery
} from '../frontend/workspace/query-sync.mjs'
import { resolveTool } from '../frontend/workspace/tool-route.mjs'

const drawing = { id: 'v_1', editor: 'drawing' }
const dashboard = { id: 'd_1', editor: 'dashboard' }

test('已有画面只打开有内容的一侧，旧 3D 链接不能把 2D 画面变成空白', () => {
  for (const requested of ['2d', '3d', undefined, 'unknown', ['3d', '2d']]) {
    assert.equal(resolveSceneView(requested, '2d'), '2d')
    assert.equal(resolveSceneView(requested, 'empty'), '2d')
    assert.equal(resolveSceneView(requested, '3d'), '3d')
  }
})

test('混合画面和新画布尊重显式 3D 链接，缺省和非法参数回到 2D', () => {
  for (const content of ['mixed', 'new']) {
    assert.equal(resolveSceneView('3d', content), '3d')
    for (const requested of [undefined, '2d', 'unknown', ['3d', '2d']]) {
      assert.equal(resolveSceneView(requested, content), '2d')
    }
  }
})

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

// 切租户后 URL 里的 `view` 还是上一个租户的画面：它必须被当成「失效深链接」，
// 也就是退回本租户默认画面，而不是抛错让整块工作台变成红色错误页。
test('链接里的画面不在当前租户时判为失效', () => {
  assert.equal(missingRequestedView([{ id: 'v_2' }], 'v_1'), true)
})

test('链接里的画面存在、或链接没写画面时不判失效', () => {
  assert.equal(missingRequestedView([{ id: 'v_1' }], 'v_1'), false)
  assert.equal(missingRequestedView([{ id: 'v_1' }], ''), false)
  assert.equal(missingRequestedView([], ''), false)
})

test('清单没返回或是脏数据时，凡有指定画面都判失效', () => {
  assert.equal(missingRequestedView([], 'v_1'), true)
  assert.equal(missingRequestedView(undefined, 'v_1'), true)
  assert.equal(missingRequestedView([null, {}], 'v_1'), true)
})
