import assert from 'node:assert/strict'
import test from 'node:test'

import { clampToViewport } from '../frontend/components/context-menu/position.mjs'

const viewport = { viewportWidth: 1440, viewportHeight: 900 }
const menu = { width: 200, height: 180 }

test('远离边缘时原样落在指针处', () => {
  assert.deepEqual(clampToViewport({ ...viewport, ...menu, x: 400, y: 300 }), {
    left: 400,
    top: 300
  })
})

test('贴右边与底边时整块收回视口内，而不是溢出屏幕', () => {
  // 指针在右下角：1340 + 200 = 1540 > 1440，820 + 180 = 1000 > 900。
  const { left, top } = clampToViewport({ ...viewport, ...menu, x: 1340, y: 820 })
  assert.equal(left, 1440 - 200 - 8)
  assert.equal(top, 900 - 180 - 8)
})

test('贴左上角时保留 gutter，面板不压住屏幕边缘', () => {
  assert.deepEqual(clampToViewport({ ...viewport, ...menu, x: 0, y: 0 }), {
    left: 8,
    top: 8
  })
})

test('负坐标（多屏拖动或旧浏览器事件）同样夹回 gutter 内', () => {
  assert.deepEqual(clampToViewport({ ...viewport, ...menu, x: -50, y: -20 }), {
    left: 8,
    top: 8
  })
})

test('面板比视口还大时不产生负数，退回 gutter', () => {
  // 夹成负数会把左边和上边切掉，比溢出更难排查：此时只能靠内容侧滚动。
  assert.deepEqual(
    clampToViewport({
      x: 100,
      y: 100,
      width: 2000,
      height: 1200,
      viewportWidth: 1440,
      viewportHeight: 900
    }),
    { left: 8, top: 8 }
  )
})

test('gutter 可覆盖：紧凑布局里可以只留 2px', () => {
  assert.deepEqual(clampToViewport({ ...viewport, ...menu, x: 0, y: 0, gutter: 2 }), {
    left: 2,
    top: 2
  })
})
