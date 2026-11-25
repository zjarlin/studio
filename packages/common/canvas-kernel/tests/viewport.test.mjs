import test from 'node:test'
import assert from 'node:assert/strict'
import { fitCanvasView } from '../frontend/core/viewport.mjs'

const page = { contentWidth: 1440, contentHeight: 900 }

test('contain 保留整页并居中，四周合计 32px 留白', () => {
  const view = fitCanvasView({ ...page, viewportWidth: 2048, viewportHeight: 1200 })
  const scale = Math.min((2048 - 32) / 1440, (1200 - 32) / 900)
  assert.equal(view.scale, scale)
  assert.equal(view.x, (2048 - 1440 * scale) / 2)
  assert.equal(view.y, (1200 - 900 * scale) / 2)
})

test('cover 取长短边较大一档铺满，并从左上对齐', () => {
  const view = fitCanvasView({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    mode: 'cover'
  })
  assert.equal(view.scale, Math.max(2000 / 1440, 1200 / 900))
  assert.deepEqual({ x: view.x, y: view.y }, { x: 0, y: 0 })
})

test('cover 在长屏上按高度铺满，不保留上下留白', () => {
  const view = fitCanvasView({
    ...page,
    viewportWidth: 1200,
    viewportHeight: 1800,
    mode: 'cover'
  })
  assert.equal(view.scale, 1800 / 900)
  assert.deepEqual({ x: view.x, y: view.y }, { x: 0, y: 0 })
})

test('width 只按宽度铺满，并从左上对齐', () => {
  const view = fitCanvasView({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1800,
    mode: 'width'
  })
  assert.equal(view.scale, 2000 / 1440)
  assert.deepEqual({ x: view.x, y: view.y }, { x: 0, y: 0 })
})

test('未知模式回落 contain，非法尺寸返回单位视图', () => {
  const fallback = fitCanvasView({
    ...page,
    viewportWidth: 2048,
    viewportHeight: 1200,
    mode: 'stretch'
  })
  assert.equal(fallback.scale, Math.min((2048 - 32) / 1440, (1200 - 32) / 900))
  assert.deepEqual(fitCanvasView({ ...page, viewportWidth: 0, viewportHeight: 0 }), {
    x: 0,
    y: 0,
    scale: 1
  })
})
