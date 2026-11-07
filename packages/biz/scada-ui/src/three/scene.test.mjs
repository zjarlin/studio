import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHARACTER_DEFAULTS,
  CONTROL_TYPES,
  FIRST_PERSON_DEFAULTS,
  WORLD_PERSIST_KEYS,
  defineCharacter,
  normalizeWorldPersist,
  resolveControlType,
  switchControlType,
  thirdPersonIntent
} from './scene.mjs'

// 白皮书 §5.7.3：3D 世界的控制模式（环绕/第一人称/第三人称）、角色行走与持久化。
// 控件类型数值与角色速度对齐 RealSCADA（见 /opt/realscada-target/refs/3d-contract.md §3.4-§3.6）。

test('控件类型覆盖环绕/第一人称/复位/第三人称/循迹巡航', () => {
  assert.deepEqual(CONTROL_TYPES, { ORBIT: 0, FIRST_PERSON: 1, RESET: 2, THIRD_PERSON: 3, CRUISE_FOLLOW: 4 })
})

test('控件类型解析出引擎组件与保留角色标记', () => {
  assert.equal(resolveControlType(0).engineModule, 'OrbitControls')
  assert.equal(resolveControlType(1).engineModule, 'PointerLockControls')
  assert.equal(resolveControlType(3).engineModule, 'ThirdPersonControls')
  assert.equal(resolveControlType(3).keepsCharacter, true)
  assert.equal(resolveControlType(4).engineModule, 'CurveLine')
  // 复位不切换到任何控件组件，只重置相机。
  assert.equal(resolveControlType(2).cameraMode, null)
  assert.equal(resolveControlType(2).engineModule, null)
  assert.throws(() => resolveControlType(9), /未知控件类型/)
})

test('切换控件类型给出角色释放/挂载与相机复位副作用', () => {
  const toThird = switchControlType(CONTROL_TYPES.ORBIT, CONTROL_TYPES.THIRD_PERSON)
  assert.equal(toThird.attachCharacter, true)
  assert.equal(toThird.releaseCharacter, false)
  assert.equal(toThird.applyControl, true)
  const fromThird = switchControlType(CONTROL_TYPES.THIRD_PERSON, CONTROL_TYPES.ORBIT)
  assert.equal(fromThird.releaseCharacter, true)
  assert.equal(fromThird.attachCharacter, false)
  const reset = switchControlType(CONTROL_TYPES.ORBIT, CONTROL_TYPES.RESET)
  assert.equal(reset.resetCamera, true)
  assert.equal(reset.applyControl, false)
})

test('第三人称按键解码：WASD 与 Shift 切换走跑', () => {
  assert.deepEqual(thirdPersonIntent({}), { moving: false, running: false, heading: 0, idle: true })
  assert.deepEqual(thirdPersonIntent({ w: true }), { moving: true, running: false, heading: 0, idle: false })
  assert.equal(thirdPersonIntent({ w: true, shift: true }).running, true)
  assert.equal(thirdPersonIntent({ a: true }).heading, Math.PI / 2)
  assert.equal(thirdPersonIntent({ d: true }).heading, -Math.PI / 2)
  assert.equal(thirdPersonIntent({ s: true }).heading, Math.PI)
  assert.equal(thirdPersonIntent({ w: true, a: true }).heading, Math.PI / 4)
  assert.equal(thirdPersonIntent({ s: true, d: true }).heading, -Math.PI / 4 - Math.PI / 2)
})

test('角色配置默认走跑速度与内置模型一致', () => {
  assert.equal(CHARACTER_DEFAULTS.characterPath, 'image/Xbot.glb')
  assert.equal(CHARACTER_DEFAULTS.runSpeed, 5)
  assert.equal(CHARACTER_DEFAULTS.walkSpeed, 2)
  assert.deepEqual(CHARACTER_DEFAULTS.thirdPersonPosition, [0, 0, 25])
  const character = defineCharacter()
  assert.equal(character.characterPath, 'image/Xbot.glb')
  const custom = defineCharacter({ runSpeed: 8, walkSpeed: 3 })
  assert.equal(custom.runSpeed, 8)
  assert.equal(custom.walkSpeed, 3)
  assert.throws(() => defineCharacter({ runSpeed: 0 }), /必须为正数/)
  assert.throws(() => defineCharacter({ thirdPersonPosition: [0, 0] }), /三元组/)
})

test('第一人称参数与原实现灵敏度一致', () => {
  assert.equal(FIRST_PERSON_DEFAULTS.sensitivity, 0.002)
  assert.equal(FIRST_PERSON_DEFAULTS.eulerOrder, 'YXZ')
})

test('3D 世界持久化键补默认、未知键报错、大小写不敏感', () => {
  assert.ok(WORLD_PERSIST_KEYS.includes('modellist'))
  assert.ok(WORLD_PERSIST_KEYS.includes('panellist3dworld'))
  assert.ok(WORLD_PERSIST_KEYS.includes('currentcamerainfo'))
  const world = normalizeWorldPersist({ modelPath: 'plant.glb', ModelList: ['a'], modelconfigver: 2 })
  assert.equal(world.modelpath, 'plant.glb')
  assert.deepEqual(world.modellist, ['a'])
  assert.equal(world.modelconfigver, 2)
  assert.deepEqual(world.routelist, [])
  assert.equal(world.modelloaded, false)
  assert.throws(() => normalizeWorldPersist({ nope: 1 }), /未知 3D 世界持久化键/)
})
