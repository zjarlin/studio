import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CAMERA_MODES,
  CRUISE_KINDS,
  SUBMODEL_ANIMATIONS,
  WORLD_FEATURES,
  advanceAnimation,
  advanceCruise,
  cameraTransform,
  defineCruise,
  defineSubModel,
  defineWorld
} from './scene-3d.mjs'

// 白皮书 §5.7.3 3D 组件：模型动画、巡航、控制模式、内置面板、子模型动画与世界特性。

test('相机控制模式覆盖环绕、第一人称与第三人称', () => {
  assert.deepEqual(Object.values(CAMERA_MODES).sort(), ['FIRST_PERSON', 'ORBIT', 'THIRD_PERSON'])
})

test('子模型动画类型覆盖移动、旋转、缩放与闪烁', () => {
  assert.deepEqual(Object.values(SUBMODEL_ANIMATIONS).sort(), ['BLINK', 'MOVE', 'ROTATE', 'SCALE'])
})

test('世界特性含视角、打光与地面', () => {
  assert.deepEqual(WORLD_FEATURES.sort(), ['GROUND', 'LIGHTING', 'VIEW'])
})

test('defineWorld 默认包含全部特性，可融合窗口/模板作为数据展示面板', () => {
  const world = defineWorld()
  assert.equal(world.view.mode, CAMERA_MODES.ORBIT)
  assert.ok(world.lighting.ambient > 0)
  assert.equal(world.ground.visible, true)
  assert.equal(world.panel.visible, false)
  const withPanel = defineWorld({ panel: { visible: true }, panelTemplate: 'alarm-summary' })
  assert.equal(withPanel.panel.template, 'alarm-summary')
  assert.throws(() => defineWorld({ features: ['NOPE'] }), /未知世界特性/)
})

test('defineSubModel 校验标识并声明动画', () => {
  const sub = defineSubModel({ id: 'pump', animations: [{ kind: 'MOVE', from: [0, 0, 0], to: [1, 0, 0], durationMillis: 1000 }] })
  assert.equal(sub.id, 'pump')
  assert.equal(sub.animations[0].kind, 'MOVE')
  assert.throws(() => defineSubModel({ id: '', animations: [] }), /缺少标识/)
  assert.throws(() => defineSubModel({ id: 'x', animations: [{ kind: 'NOPE' }] }), /未知子模型动画/)
})

test('defineCruise 校验路点数量与类型', () => {
  const waypoint = defineCruise({ kind: 'waypoint', points: [[0, 0, 0], [5, 0, 0]], dwellMillis: 1000 })
  assert.equal(waypoint.kind, CRUISE_KINDS.WAYPOINT)
  assert.equal(waypoint.dwellMillis, 1000)
  const trajectory = defineCruise({ kind: 'trajectory', points: [[0, 0, 0], [10, 0, 0]], durationMillis: 2000 })
  assert.equal(trajectory.kind, CRUISE_KINDS.TRAJECTORY)
  assert.equal(trajectory.durationMillis, 2000)
  assert.throws(() => defineCruise({ kind: 'waypoint', points: [[0, 0, 0]] }), /至少需要两个路点/)
  assert.throws(() => defineCruise({ kind: 'waypoint', points: [[0, 0], [1, 1]] }), /三元组/)
  assert.throws(() => defineCruise({ kind: 'NOPE', points: [[0, 0, 0], [1, 1, 1]] }), /未知巡航类型/)
})

test('cameraTransform 按模式生成相机位置', () => {
  const world = defineWorld()
  // 环绕：角度 90°、距离 10 → eye ≈ (10, 0, 0)
  const orbit = cameraTransform(world, 'orbit', { angle: Math.PI / 2, distance: 10 })
  assert.equal(orbit.mode, CAMERA_MODES.ORBIT)
  assert.ok(Math.abs(orbit.eye[0] - 10) < 1e-6)
  // 第一人称：eye 直接给定
  const fp = cameraTransform(world, 'first_person', { eye: [1, 2, 3], target: [0, 0, 0] })
  assert.deepEqual(fp.eye, [1, 2, 3])
  // 第三人称：相机后退到目标之后
  const tp = cameraTransform(world, 'third_person', { eye: [1, 2, 3], offset: [0, 2, 6] })
  assert.deepEqual(tp.target, [1, 2, 3])
  assert.deepEqual(tp.eye, [1, 4, 9])
  assert.throws(() => cameraTransform(world, 'nope'), /未知相机模式/)
})

test('定点巡航按停驻时间逐点切换', () => {
  const cruise = defineCruise({ kind: 'waypoint', points: [[0, 0, 0], [5, 0, 0], [10, 0, 0]], dwellMillis: 1000 })
  assert.deepEqual(advanceCruise(cruise, 0).position, [0, 0, 0])
  assert.deepEqual(advanceCruise(cruise, 1500).position, [5, 0, 0])
  assert.equal(advanceCruise(cruise, 3000).done, true)
  assert.deepEqual(advanceCruise(cruise, 3000).position, [10, 0, 0])
})

test('轨迹巡航在线段间线性插值', () => {
  const cruise = defineCruise({ kind: 'trajectory', points: [[0, 0, 0], [10, 0, 0]], durationMillis: 1000 })
  const half = advanceCruise(cruise, 500)
  assert.equal(half.done, false)
  assert.deepEqual(half.position, [5, 0, 0])
  assert.equal(advanceCruise(cruise, 1000).done, true)
})

test('移动动画按进度插值', () => {
  const animation = { kind: 'MOVE', from: [0, 0, 0], to: [10, 0, 0], durationMillis: 1000, loop: false }
  assert.deepEqual(advanceAnimation(animation, 500).offset, [5, 0, 0])
  assert.deepEqual(advanceAnimation(animation, 1500).offset, [10, 0, 0])
})

test('旋转动画按进度给出角度', () => {
  const animation = { kind: 'ROTATE', axis: 'y', degrees: 360, durationMillis: 1000, loop: false }
  assert.equal(advanceAnimation(animation, 500).rotate.degrees, 180)
})

test('缩放动画在起止之间插值', () => {
  const animation = { kind: 'SCALE', from: 1, to: 1.2, durationMillis: 1000, loop: false }
  assert.equal(advanceAnimation(animation, 500).scale, 1.1)
})

test('闪烁动画按周期切换可见性', () => {
  const animation = { kind: 'BLINK', intervalMillis: 500, durationMillis: null }
  assert.equal(advanceAnimation(animation, 0).visible, true)
  assert.equal(advanceAnimation(animation, 500).visible, false)
  assert.equal(advanceAnimation(animation, 1000).visible, true)
  // 带总时长时结束后固定为可见
  const bounded = { kind: 'BLINK', intervalMillis: 500, durationMillis: 1000 }
  assert.equal(advanceAnimation(bounded, 1500).finished, true)
  assert.equal(advanceAnimation(bounded, 1500).visible, true)
})

test('循环动画按周期重复', () => {
  const animation = { kind: 'MOVE', from: [0, 0, 0], to: [10, 0, 0], durationMillis: 1000, loop: true }
  assert.deepEqual(advanceAnimation(animation, 1500).offset, [5, 0, 0])
})

test('综合场景：3D 世界 + 子模型动画 + 巡航路线协同', () => {
  const world = defineWorld({ panel: { visible: true }, panelTemplate: 'alarm-summary' })
  const sub = defineSubModel({ id: 'pump', animations: [{ kind: 'ROTATE', axis: 'y', degrees: 360, durationMillis: 1000, loop: true }] })
  const cruise = defineCruise({ kind: 'trajectory', points: [[0, 0, 0], [5, 0, 0], [10, 0, 0]], durationMillis: 2000 })
  // 相机按巡航推进
  const cam = advanceCruise(cruise, 1000)
  assert.deepEqual(cam.position, [5, 0, 0])
  // 子模型旋转半圈
  assert.equal(advanceAnimation(sub.animations[0], 500).rotate.degrees, 180)
  // 世界显示特性齐全
  assert.ok(world.features.includes('VIEW'))
  assert.equal(world.panel.template, 'alarm-summary')
})
