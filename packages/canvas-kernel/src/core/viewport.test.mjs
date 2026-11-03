import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CANVAS_ZOOM_MAX,
  CANVAS_ZOOM_MIN,
  clampCanvasZoom,
  wheelCanvasZoomFactor,
  zoomCanvasAt
} from './viewport.mjs'

test('缩放边界钳位并拒绝非数值', () => {
  assert.equal(clampCanvasZoom(0), CANVAS_ZOOM_MIN)
  assert.equal(clampCanvasZoom(99), CANVAS_ZOOM_MAX)
  assert.equal(clampCanvasZoom(Number.NaN), 1)
})

test('锚点缩放保持锚点下的世界坐标不动', () => {
  const before = { x: 40, y: -20, scale: 1.5 }
  const anchor = { x: 320, y: 180 }
  const worldBefore = {
    x: (anchor.x - before.x) / before.scale,
    y: (anchor.y - before.y) / before.scale
  }
  const after = zoomCanvasAt(before, 1.6, anchor)
  assert.ok(Math.abs((anchor.x - after.x) / after.scale - worldBefore.x) < 1e-9)
  assert.ok(Math.abs((anchor.y - after.y) / after.scale - worldBefore.y) < 1e-9)
  assert.ok(Math.abs(after.scale - 2.4) < 1e-9)
})

test('滚轮增量方向正确且零增量不缩放', () => {
  assert.ok(wheelCanvasZoomFactor(-120) > 1)
  assert.ok(wheelCanvasZoomFactor(120) < 1)
  assert.equal(wheelCanvasZoomFactor(0), 1)
})
