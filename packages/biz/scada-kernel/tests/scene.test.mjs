import test from 'node:test'
import assert from 'node:assert/strict'
import { validateScene } from '../frontend/graphics/scene.mjs'

// 节点落位的夹取规则：小图标要给右下角名称标签留位置（144×145 的标签框），
// 而整页级图元（1024×640 的多文件源码包）比标签框宽得多，右/下边界必须按图元自身尺寸算。
// 「铺满画布」按钮要能真的铺满，就靠这条边界；历史上写成 Math.max(symbol.width, 144) 时，
// 1024 宽的图元算出的 boundX 为负，x 被锁在 112.5，铺满永远差一截。
//
// 左边界另有 16px 冗余（minX = -NODE_BOX_MIN_X）：标签框相对图元是 x=-16..144，节点原点
// 至少要 16 才能让标签左沿不出画布。所以「图元装得下」时 x 的最小值是 16，不是 0；
// 只有图元本身比画布还宽（boundX=0）时才会压到 0 —— 铺满正是这种情形。
const catalog = [
  { code: 'page', name: '整页图元', width: 1024, height: 640, ports: [] },
  { code: 'icon', name: '图标', width: 128, height: 128, ports: [] }
]
const node = (symbol, x, y, scale = 1) => ({
  id: 'node-1', symbol, x, y, scale, rotation: 0, label: '', state: 'idle'
})
const scene = (width, height, nodes) => ({ version: 1, width, height, nodes, connections: [] })
const place = (nodes, options) => {
  const result = validateScene(scene(1440, 900, nodes), catalog, options)
  return { x: result.nodes[0].x, y: result.nodes[0].y }
}

test('整页图元按画幅铺满：x/y 归零不被 144px 标签框顶回来', () => {
  // 1440×900 ÷ 1024×640 = 1.40625，正是「铺满画布」算出的缩放。
  assert.deepEqual(place([node('page', 0, 0, 1.4063)]), { x: 0, y: 0 })
})

test('整页图元比画布略宽时贴左边界，而不是被钳到中间', () => {
  assert.deepEqual(place([node('page', 0, 0, 1.5)]), { x: 0, y: 0 })
  assert.deepEqual(place([node('page', 320, 0, 1.5)]), { x: 0, y: 0 })
})

test('小图标仍按 144×145 的标签包围盒夹在画布内', () => {
  // 右边界 1440-144=1296；下边界 900-154=746（图元高 128 + 标签命中区 26）。
  assert.deepEqual(place([node('icon', 5000, 0)]), { x: 1296, y: 0 })
  assert.deepEqual(place([node('icon', 1400, 0)]), { x: 1296, y: 0 })
  // 左边界 16：再往左名称标签就露出画布了。
  assert.deepEqual(place([node('icon', -500, 0)]), { x: 16, y: 0 })
  assert.deepEqual(place([node('icon', 0, 5000)]), { x: 16, y: 746 })
})

test('整页图元的下边界按自身高度 + 26 的命中区算', () => {
  // 640+26=666 ⇒ 900-666=234；宽度 1024 装得下，所以 x 只能到 16。
  assert.deepEqual(place([node('page', 0, 600)]), { x: 16, y: 234 })
  // 放大 2 倍后比画布还高，高度/位置一起归零。
  assert.deepEqual(place([node('page', 0, 0, 2)]), { x: 0, y: 0 })
})

test('local 模式（组合内部坐标系）完全不夹取', () => {
  assert.deepEqual(place([node('icon', 5000, 5000)], { local: true }), { x: 5000, y: 5000 })
})
