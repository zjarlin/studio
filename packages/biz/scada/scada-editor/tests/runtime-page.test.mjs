import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isRuntimePageNode, runtimePageStyle, shouldSkipCanvasParts } from '../frontend/graphics/composition/runtime-page.mjs'

// 这组用例盯的是「运行态页面控件被当成一张图」的两个真实缺陷：
//
//   1. 盒子被拉大而内容不缩放 —— 让 `getComputedStyle(node).width` 等于
//      `natural × scale`，页面就成了一块被拉宽的截图（实测 760×140 → 1169×215）。
//   2. `transform-origin` 不是左上角 —— 盒子会按中心放大，与画布背景错位。
//
// 所以判据写成「布局尺寸必须等于声明尺寸」「缩放只出现在 transform 里」，
// 而不是「看起来差不多」。

const pageCodes = new Set(['page-query-bar', 'page-asset-table', 'page-asset-form', 'page-action-button'])
const natural = { width: 760, height: 140 }

test('运行态定位：盒子保持声明尺寸，缩放只放 transform', () => {
  const style = runtimePageStyle({ x: 20, y: 164, scale: 1.32 }, natural, { x: 11, y: 22, scale: 1.5 })
  // 位置 = 视口偏移 + 世界坐标 × 视口缩放
  assert.equal(style.left, '41px')   // 11 + 20*1.5
  assert.equal(style.top, '268px')   // 22 + 164*1.5
  // 盒子不乘缩放：截图化就发生在这里
  assert.equal(style.width, '760px')
  assert.equal(style.height, '140px')
  // 放大倍数 = 图元自身缩放 × 视口缩放
  assert.equal(style.transform, 'scale(1.98)')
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
  assert.equal(style.transform, 'scale(2)')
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
