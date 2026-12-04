import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isRuntimePageNode, runtimePageStyle, shouldSkipCanvasParts } from '../frontend/graphics/composition/runtime-page.mjs'

const pageCodes = new Set(['page-query-bar', 'page-asset-table', 'page-asset-form', 'page-action-button'])
const natural = { width: 760, height: 140 }

test('运行态定位：宽屏扩大排版区域而不放大字号', () => {
  const style = runtimePageStyle({ x: 20, y: 164, scale: 1.32 }, natural, { x: 11, y: 22, scale: 1.5 })
  // 位置 = 视口偏移 + 世界坐标 × 视口缩放
  assert.equal(style.left, '41px')   // 11 + 20*1.5
  assert.equal(style.top, '268px')   // 22 + 164*1.5
  // 表格可以多显示几列，而非将每个字放大近两倍。
  assert.equal(style.width, `${760 * 1.98}px`)
  assert.equal(style.height, `${140 * 1.98}px`)
  assert.equal(style.transform, 'scale(1)')
})

test('运行态定位：自身缩放为 0 / 缺失时按 1 处理，不产出 0 尺寸', () => {
  const style = runtimePageStyle({ x: 0, y: 0 }, natural, { x: 0, y: 0, scale: 1 })
  assert.equal(style.width, '760px')
  assert.equal(style.height, '140px')
  assert.equal(style.transform, 'scale(1)')
})

test('运行态定位：视口缺失时退化成「世界坐标即像素」', () => {
  const style = runtimePageStyle({ x: 30, y: 40, scale: 2 }, natural, undefined)
  assert.equal(style.left, '30px')
  assert.equal(style.top, '40px')
  assert.equal(style.width, '1520px')
  assert.equal(style.transform, 'scale(1)')
})

test('运行态只接管页面控件本身，不接管组合图元里的子控件', () => {
  const parents = new Map([['child-1', 'group-1']])
  assert.equal(isRuntimePageNode({ id: 'n1', symbol: 'page-query-bar' }, pageCodes, new Map()), true)
  assert.equal(isRuntimePageNode({ id: 'child-1', symbol: 'page-query-bar' }, pageCodes, parents), false)
  assert.equal(isRuntimePageNode({ id: 'n2', symbol: 'centrifugal-pump' }, pageCodes, new Map()), false)
  assert.equal(isRuntimePageNode(undefined, pageCodes, new Map()), false)
})

test('运行态跳过静态 parts，设计态必须画（否则图元在画布上不可选）', () => {
  assert.equal(shouldSkipCanvasParts(false, 'page-query-bar', pageCodes), true)
  assert.equal(shouldSkipCanvasParts(true, 'page-query-bar', pageCodes), false)
  // 非页面控件（泵、阀）照旧走画布层，不能被这条误伤。
  assert.equal(shouldSkipCanvasParts(false, 'centrifugal-pump', pageCodes), false)
})

test('窄屏保留声明布局，整体缩小以保持画布坐标对齐', () => {
  const style = runtimePageStyle({ x: 20, y: 16 }, natural, { x: 0, y: 0, scale: 0.75 })
  assert.equal(style.width, '760px')
  assert.equal(style.transform, 'scale(0.75)')
  assert.equal(style.left, '15px')
})
