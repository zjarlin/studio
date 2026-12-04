import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeSpotOf, PLACEMENT_GAP } from '../frontend/graphics/composition/placement.mjs'

// 这组用例盯的是一个真实缺陷：调色板连点两个大图元，第二颗完全盖住第一颗。
// 早先的落点是 `180 + n*24`，对 1040×640 / 1400×840 的页面布局图元等于原地叠加。

const crud = { width: 1040, height: 640 }
const split = { width: 1400, height: 840 }
const scene = { width: 1920, height: 1080 }

test('空画布：落在候选点本身，不做多余位移', () => {
  const spot = freeSpotOf({ candidate: { x: 180, y: 140 }, size: crud, occupied: [], scene })
  assert.deepEqual(spot, { x: 180, y: 140 })
})

test('与已有图元重叠时向右排开，间隙不小于 PLACEMENT_GAP', () => {
  // 画面要够宽（1920 装不下「180 + 1040 + 16 + 1040」）：这条只验「同一行往右排」，
  // 换行那一条由下一个用例负责。
  const spot = freeSpotOf({
    candidate: { x: 180, y: 140 },
    size: crud,
    occupied: [{ x: 180, y: 140, ...crud }],
    scene: { width: 4000, height: 1080 }
  })
  assert.equal(spot.y, 140, '同一行放得下就不该换行')
  assert.ok(spot.x >= 180 + crud.width + PLACEMENT_GAP - 1, `实际 x=${spot.x}`)
})

test('同一行放不下时换到已占用区下沿，且不重叠', () => {
  const spot = freeSpotOf({
    candidate: { x: 180, y: 140 },
    size: split,
    occupied: [{ x: 180, y: 140, ...split }],
    scene: { width: 1600, height: 1080 }
  })
  assert.equal(spot.x, 180, '换行后回到候选点的 x')
  assert.ok(spot.y >= 140 + split.height + PLACEMENT_GAP - 1, `实际 y=${spot.y}`)
})

test('两个大图元连点：第二颗不覆盖第一颗（真实尺寸）', () => {
  const first = freeSpotOf({ candidate: { x: 180, y: 140 }, size: split, occupied: [], scene })
  const second = freeSpotOf({
    candidate: { x: 180, y: 140 },
    size: crud,
    occupied: [{ ...first, ...split }],
    scene
  })
  const overlap =
    second.x < first.x + split.width && first.x < second.x + crud.width
    && second.y < first.y + split.height && first.y < second.y + crud.height
  assert.equal(overlap, false, `第二颗落在 (${second.x},${second.y})，仍与第一颗重叠`)
})

test('已有图元含形状（只有 x/y/width/height）时同样避开', () => {
  const spot = freeSpotOf({
    candidate: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    occupied: [{ x: 0, y: 0, width: 120, height: 120 }],
    scene: { width: 1000, height: 1000 }
  })
  assert.ok(spot.x >= 120 + PLACEMENT_GAP - 1 || spot.y >= 120 + PLACEMENT_GAP - 1)
})

test('退化输入不抛错：尺寸缺失按 1×1 处理，占用项不合法就忽略', () => {
  const spot = freeSpotOf({
    candidate: { x: 10, y: 10 },
    size: {},
    occupied: [null, { x: 'a', y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0, height: 0 }],
    scene: {}
  })
  assert.deepEqual(spot, { x: 10, y: 10 })
})

// ---- 画布撑开：落点算对了但画布装不下，等于白算 ----
//
// 真实现场：1440×900 的默认画布放「1400×840 左树右表」，`freeSpotOf` 把第二颗
// 排到 y=890，随后 `validateScene` 的 `clampNodePosition` 把它夹回 y=234，
// 于是第二颗整块压在第二颗上 —— 用户看到的就是「只有一个图元、硬撑整页」。

import { canvasForSpot } from '../frontend/graphics/composition/placement.mjs'

test('小图元落在画布内：不申请撑开画布', () => {
  const size = canvasForSpot({ spot: { x: 180, y: 140, width: 128, height: 128 }, scene: { width: 1440, height: 900 } })
  assert.equal(size.grown, false)
  assert.deepEqual({ width: size.width, height: size.height }, { width: 1440, height: 900 })
})

test('落点加图元超出右边界：画布按「x + 图元宽」长大', () => {
  const size = canvasForSpot({
    spot: { x: 180, y: 140, width: 1400, height: 840 },
    scene: { width: 1440, height: 900 }
  })
  assert.equal(size.grown, true)
  assert.equal(size.width, 180 + 1400, '右侧要紧贴图元右沿，不留多余的 144 标签框')
  assert.equal(size.height, 140 + 840 + 26, '下方要给名称标签留 26px 命中区')
})

test('小图元的右边界不少于 144：名称标签不能被挤出画布', () => {
  // x=1300 + 128 = 1428 落在 1440 内，但标签框要 144 宽 → 1300+144=1444 > 1440。
  const size = canvasForSpot({ spot: { x: 1300, y: 0, width: 128, height: 128 }, scene: { width: 1440, height: 900 } })
  assert.equal(size.width, 1444)
})

test('只放大不缩小：落点靠左时原尺寸保持不变', () => {
  const size = canvasForSpot({ spot: { x: 0, y: 0, width: 128, height: 128 }, scene: { width: 1920, height: 1080 } })
  assert.deepEqual({ width: size.width, height: size.height, grown: size.grown },
    { width: 1920, height: 1080, grown: false })
})

test('不越过后端 8192 硬限', () => {
  const size = canvasForSpot({ spot: { x: 8000, y: 8000, width: 1400, height: 840 }, scene: { width: 1440, height: 900 } })
  assert.equal(size.width, 8192)
  assert.equal(size.height, 8192)
})
