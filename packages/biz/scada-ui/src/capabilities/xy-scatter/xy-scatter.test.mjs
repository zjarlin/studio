import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPairs, markerSymbol, nearestMarkers, scale, xyDomain, xyPath } from './xy-scatter.mjs'

const pt = (t, v) => ({ t, v })

test('buildPairs 仅在同一时刻两侧均有数值时成点', () => {
  const x = [pt(1, 10), pt(2, 20), pt(3, 30), pt(4, null)]
  const y = [pt(1, 100), pt(3, 300), pt(4, 400)]
  const pairs = buildPairs(x, y)
  assert.deepEqual(pairs, [
    { t: 1, x: 10, y: 100 },
    { t: 3, x: 30, y: 300 }
  ])
})

test('buildPairs 处理空输入并按时间升序', () => {
  assert.deepEqual(buildPairs([], []), [])
  assert.deepEqual(buildPairs(undefined, undefined), [])
  const pairs = buildPairs([pt(3, 1), pt(1, 1)], [pt(3, 2), pt(1, 2)])
  assert.deepEqual(
    pairs.map((p) => p.t),
    [1, 3]
  )
})

test('xyDomain 计算坐标域，常量加窄带，空集回退', () => {
  const pairs = [
    { t: 1, x: 5, y: 50 },
    { t: 2, x: 9, y: 90 }
  ]
  assert.deepEqual(xyDomain(pairs, 'x'), { min: 5, max: 9 })
  assert.deepEqual(xyDomain(pairs, 'y'), { min: 50, max: 90 })
  assert.deepEqual(xyDomain([{ t: 1, x: 5, y: 5 }], 'x'), { min: 4, max: 6 })
  assert.deepEqual(xyDomain([], 'x'), { min: 0, max: 1 })
})

test('scale 把值映射到画布内边距区间', () => {
  const domain = { min: 0, max: 10 }
  assert.equal(scale(0, domain, 100, 10), 10)
  assert.equal(scale(10, domain, 100, 10), 90)
  assert.equal(scale(5, domain, 100, 10), 50)
  // 常量/窄带放在内区间中点，避免越界。
  assert.equal(scale(0, { min: 5, max: 5 }, 100, 10), 50)
  // 超出域的值被夹取到边界。
  assert.equal(scale(-5, domain, 100, 10), 10)
  assert.equal(scale(99, domain, 100, 10), 90)
})

test('xyPath 生成折线；虚线模式插入断笔', () => {
  const pairs = [
    { t: 1, x: 0, y: 0 },
    { t: 2, x: 5, y: 5 },
    { t: 3, x: 10, y: 10 }
  ]
  const scaleArgs = {
    xDomain: { min: 0, max: 10 },
    yDomain: { min: 0, max: 10 },
    width: 100,
    height: 100,
    pad: 10
  }
  const solid = xyPath(pairs, scaleArgs)
  assert.match(solid, /^M/)
  assert.equal(solid.split('M').length - 1, 1)
  const dashed = xyPath(pairs, { ...scaleArgs, dashed: true })
  assert.ok(dashed.split('M').length - 1 >= 2, '虚线应至少断一次')
  assert.equal(xyPath([], scaleArgs), '')
})

test('nearestMarkers 取最近 N 个，默认参考末点', () => {
  const pairs = [
    { t: 1, x: 0, y: 0 },
    { t: 2, x: 10, y: 0 },
    { t: 3, x: 9, y: 1 }
  ]
  const near = nearestMarkers(pairs, null, 2)
  assert.deepEqual(
    near.map((p) => p.t),
    [3, 2]
  )
  const byRef = nearestMarkers(pairs, { x: 0, y: 0 }, 1)
  assert.deepEqual(
    byRef.map((p) => p.t),
    [1]
  )
  assert.deepEqual(nearestMarkers(pairs, null, 0), [])
})

test('markerSymbol 按标记图形返回对应 SVG 元素', () => {
  assert.deepEqual(markerSymbol('circle', 10, 20, 3), { type: 'circle', cx: 10, cy: 20, r: 3 })
  assert.equal(markerSymbol('square', 10, 20, 3).type, 'rect')
  assert.equal(markerSymbol('triangle', 10, 20, 3).type, 'polygon')
  assert.equal(markerSymbol('diamond', 10, 20, 3).type, 'polygon')
  assert.equal(markerSymbol('unknown', 10, 20, 3).type, 'circle')
})
