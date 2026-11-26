// 驾驶舱的两条纯规则：偏好归一化 与 选择解析。
//
// 这两条以前会写在组件 computed 里，只能靠浏览器点一遍验；现在把它们钉在本机用例上：
// 偏好写坏、呈现器被卸载、从没选过，这三种状态各自有确定的界面结果。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  EMPTY_COCKPIT_CONFIG,
  normalizeCockpitConfig,
  selectionOf
} from '../shared/normalize.mjs'
import { resolveCockpitView } from '../shared/resolve.mjs'

const publishedCanvas = {
  id: 'scada/published-page',
  defaultSelection: { kind: 'scada/published-page', code: 'home_overview', title: '首页概览' }
}
const gridCanvas = { id: 'scene/grid' }

test('坏形状一律收敛成空偏好，不做部分生效', () => {
  const broken = [
    undefined,
    null,
    42,
    'home_overview',
    [],
    { code: 'home_overview' },
    { kind: 'scada/published-page' },
    { kind: 'Scada/Published', code: 'home_overview' },
    { kind: 'scada/published-page', code: 'Home Overview' },
    { kind: 'scada/published-page', code: '../etc/passwd' },
    { kind: '', code: '' }
  ]
  for (const value of broken) {
    assert.deepEqual(normalizeCockpitConfig(value), EMPTY_COCKPIT_CONFIG, `应丢弃：${JSON.stringify(value)}`)
  }
})

test('合法选择保留三段，标题缺失时由 code 顶替', () => {
  assert.deepEqual(
    normalizeCockpitConfig({ kind: 'scada/published-page', code: 'home_overview', title: ' 首页概览 ' }),
    { kind: 'scada/published-page', code: 'home_overview', title: '首页概览' }
  )
  assert.deepEqual(normalizeCockpitConfig({ kind: 'scene/grid', code: 'wall-1' }), {
    kind: 'scene/grid',
    code: 'wall-1'
  })
  assert.deepEqual(selectionOf({ kind: 'scene/grid', code: 'wall-1' }), {
    kind: 'scene/grid',
    code: 'wall-1',
    title: 'wall-1'
  })
  assert.equal(selectionOf(EMPTY_COCKPIT_CONFIG), undefined)
})

test('偏好指向在场呈现器时直接画它选中的画面', () => {
  const view = resolveCockpitView(
    [publishedCanvas, gridCanvas],
    { kind: 'scene/grid', code: 'wall-1', title: '生产大屏' }
  )
  assert.equal(view.status, 'canvas')
  assert.equal(view.contribution, gridCanvas)
  assert.deepEqual(view.selection, { kind: 'scene/grid', code: 'wall-1', title: '生产大屏' })
  assert.equal(view.missingKind, undefined)
})

test('未选择时回落到第一个声明了默认画面的呈现器', () => {
  const view = resolveCockpitView([gridCanvas, publishedCanvas], undefined)
  assert.equal(view.status, 'fallback')
  assert.equal(view.contribution, publishedCanvas)
  assert.equal(view.selection.code, 'home_overview')
  assert.equal(view.missingKind, undefined)
})

test('选中的呈现器被卸载：回落并说明缺了哪一个', () => {
  const view = resolveCockpitView([publishedCanvas], { kind: 'scene/grid', code: 'wall-1' })
  assert.equal(view.status, 'fallback')
  assert.equal(view.contribution, publishedCanvas)
  assert.equal(view.missingKind, 'scene/grid')
})

test('一个呈现器都没有时是空态，不是白屏', () => {
  assert.deepEqual(resolveCockpitView([], undefined), { status: 'empty' })
  // 只有「没有默认画面」的呈现器、且偏好指向一个不存在的呈现器：同样无处可画。
  assert.deepEqual(resolveCockpitView([gridCanvas], { kind: 'scene/other', code: 'wall-1' }), {
    status: 'empty',
    missingKind: 'scene/other'
  })
})

test('偏好选中了没有默认画面的呈现器，也算有效选择', () => {
  // 默认画面只用于「没选过」的回落；用户显式选过的呈现器不需要有默认值。
  const view = resolveCockpitView([gridCanvas], { kind: 'scene/grid', code: 'wall-1' })
  assert.equal(view.status, 'canvas')
  assert.equal(view.contribution, gridCanvas)
})

test('固定画面：不看偏好，直接画指定的那一份', () => {
  const view = resolveCockpitView(
    [publishedCanvas, gridCanvas],
    { kind: 'scene/grid', code: 'wall-1' },
    { code: 'home_overview' }
  )
  // 偏好指向 grid，但页面要求固定画面：优先用偏好里的呈现器画这个 code。
  assert.equal(view.status, 'canvas')
  assert.equal(view.contribution, gridCanvas)
  assert.equal(view.selection.code, 'home_overview')
})

test('固定画面可指定呈现器；指定的不在场时回落默认呈现器', () => {
  const explicit = resolveCockpitView([publishedCanvas, gridCanvas], undefined, {
    code: 'home_overview',
    renderer: 'scada/published-page'
  })
  assert.equal(explicit.contribution, publishedCanvas)

  const missing = resolveCockpitView([publishedCanvas, gridCanvas], undefined, {
    code: 'home_overview',
    renderer: 'scene/absent'
  })
  // 指定的呈现器没装：用默认呈现器画同一份画面，而不是把画面变成空态。
  assert.equal(missing.status, 'canvas')
  assert.equal(missing.contribution, publishedCanvas)
})
