import test from 'node:test'
import assert from 'node:assert/strict'
import { canvasViewFillsViewport, fitCanvasView, focusCanvasView } from '../frontend/core/viewport.mjs'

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

test('聚焦对象把矩形居中，小对象最高只放大两倍', () => {
    const view = focusCanvasView({
        viewportWidth: 1200,
        viewportHeight: 800,
        bounds: { x: 100, y: 50, width: 160, height: 80 }
    })
    assert.equal(view.scale, 2)
    assert.equal(view.x, 240)
    assert.equal(view.y, 220)
    assert.equal(100 * view.scale + view.x + 160 * view.scale / 2, 1200 / 2)
    assert.equal(50 * view.scale + view.y + 80 * view.scale / 2, 800 / 2)
})

test('聚焦大对象按可用视口缩放，并允许调用方提高最大倍率', () => {
    const large = focusCanvasView({
        viewportWidth: 1200,
        viewportHeight: 800,
        bounds: { x: 1000, y: -200, width: 1000, height: 500 }
    })
    assert.equal(large.scale, 1152 / 1000)
    const closer = focusCanvasView({
        viewportWidth: 1200,
        viewportHeight: 800,
        gap: 0,
        maxScale: 4,
        bounds: { x: 10, y: 20, width: 40, height: 20 }
    })
    assert.equal(closer.scale, 4)
    assert.equal(10 * closer.scale + closer.x + 40 * closer.scale / 2, 600)
})

test('keepScale 下聚光只平移不缩放，对象仍居中于视口', () => {
    // 整页适应视图：1440×900 页面放进 1920×1080 视口，scale 0.9、居中。
    const view = focusCanvasView({
        viewportWidth: 1920,
        viewportHeight: 1080,
        bounds: { x: 100, y: 50, width: 160, height: 80 },
        keepScale: true,
        scale: 0.9,
        gap: 0,
        maxScale: 2
    })
    assert.equal(view.scale, 0.9)
    assert.equal(100 * view.scale + view.x + 160 * view.scale / 2, 1920 / 2)
    assert.equal(50 * view.scale + view.y + 80 * view.scale / 2, 1080 / 2)
})

test('聚焦的非法视口或矩形退回单位视图', () => {
    assert.deepEqual(
        focusCanvasView({ viewportWidth: 0, viewportHeight: 800, bounds: { x: 0, y: 0, width: 10, height: 10 } }),
        { x: 0, y: 0, scale: 1 }
    )
    assert.deepEqual(
        focusCanvasView({ viewportWidth: 1200, viewportHeight: 800, bounds: { x: 0, y: 0, width: 0, height: 10 } }),
        { x: 0, y: 0, scale: 1 }
    )
})

test('铺满检测：cover 覆盖视口，contain、缩小和平移露出舞台底色都算未铺满', () => {
  const cover = fitCanvasView({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    mode: 'cover'
  })
  assert.equal(canvasViewFillsViewport({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    view: cover
  }), true)

  const contain = fitCanvasView({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    mode: 'contain'
  })
  assert.equal(canvasViewFillsViewport({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    view: contain
  }), false)

  assert.equal(canvasViewFillsViewport({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    view: { ...cover, x: -40, y: 0 }
  }), false)
  assert.equal(canvasViewFillsViewport({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    view: { ...cover, scale: cover.scale * 0.9 }
  }), false)
  assert.equal(canvasViewFillsViewport({
    ...page,
    viewportWidth: 2000,
    viewportHeight: 1200,
    view: { x: 0, y: 0, scale: 0 }
  }), false)
})
