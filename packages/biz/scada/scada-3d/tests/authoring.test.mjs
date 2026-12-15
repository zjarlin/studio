import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyIndustrialScene, validateIndustrialScene } from '../../scada-kernel/frontend/protocol/industrial-scene-dsl.mjs'
import {
  DSL_EQUIPMENT_TYPES,
  EQUIPMENT_PALETTE,
  PALETTE_TYPES,
  addEquipment,
  connectPorts,
  duplicateEquipment,
  findPlacement,
  nextEntityId,
  removeEquipment,
  removePipeline
} from '../frontend/views/scada/text-to-3d/industrial/authoring.mjs'

test('图元目录覆盖 DSL 的全部设备族', () => {
  assert.deepEqual(PALETTE_TYPES, DSL_EQUIPMENT_TYPES)
  for (const preset of EQUIPMENT_PALETTE) {
    assert.ok(preset.size.every((value) => value > 0), `${preset.type} 尺寸必须为正`)
    assert.match(preset.color, /^#[0-9a-f]{6}$/i)
  }
})

test('每个 3D 图元都能加入空场景并通过 DSL 校验', () => {
  let scene = emptyIndustrialScene()
  // 12 个图元同时存在时默认 40×30 厂区放不下；这里只验证目录与校验，给足场地。
  scene.site = { width: 120, depth: 100, grid: true }
  for (const preset of EQUIPMENT_PALETTE) {
    const result = addEquipment(scene, preset.type, { label: `${preset.type} 测试`, tag: `${preset.tagPrefix}-TEST` })
    scene = result.scene
    const item = scene.equipment.find((node) => node.id === result.id)
    assert.ok(item, `${preset.type} 没有进入场景`)
    assert.equal(item.type, preset.type)
    assert.equal(item.position[1], preset.size[1] / 2)
    assert.ok(item.ports.length >= 0)
  }
  assert.equal(scene.equipment.length, EQUIPMENT_PALETTE.length)
  assert.equal(scene.equipment.length, new Set(scene.equipment.map((item) => item.id)).size)
  validateIndustrialScene(scene, { allowEmpty: true })
})

test('自动落位不会与已有设备重叠，也不会越出厂区', () => {
  let scene = emptyIndustrialScene()
  for (let index = 0; index < 8; index += 1) {
    scene = addEquipment(scene, 'tank').scene
  }
  for (const item of scene.equipment) {
    const reach = Math.max(...item.size) / 2
    assert.ok(Math.abs(item.position[0]) + reach <= scene.site.width / 2 + 1e-6)
    assert.ok(Math.abs(item.position[2]) + reach <= scene.site.depth / 2 + 1e-6)
  }
  for (let a = 0; a < scene.equipment.length; a += 1) {
    for (let b = a + 1; b < scene.equipment.length; b += 1) {
      const first = scene.equipment[a]
      const second = scene.equipment[b]
      const overlapX = Math.abs(first.position[0] - second.position[0]) < (first.size[0] + second.size[0]) / 2
      const overlapZ = Math.abs(first.position[2] - second.position[2]) < (first.size[2] + second.size[2]) / 2
      assert.ok(!overlapX || !overlapZ, `${first.id} 与 ${second.id} 重叠`)
    }
  }
})

test('端口连线按方向纠正起点终点并生成合法管线', () => {
  let scene = emptyIndustrialScene()
  const basin = addEquipment(scene, 'basin', { label: '调节池', tag: 'TK-1' })
  scene = basin.scene
  const pump = addEquipment(scene, 'pump', { label: '提升泵', tag: 'P-1' })
  scene = pump.scene
  const result = connectPorts(
    scene,
    { equipment: pump.id, port: 'discharge' },
    { equipment: basin.id, port: 'inlet' }
  )
  scene = result.scene
  assert.equal(scene.pipelines.length, 1)
  const pipeline = scene.pipelines[0]
  assert.equal(pipeline.from.equipment, pump.id)
  assert.equal(pipeline.from.port, 'discharge')
  assert.equal(pipeline.to.equipment, basin.id)
  assert.equal(pipeline.to.port, 'inlet')
  assert.equal(pipeline.medium, 'water')

  // 反向点击会自动纠正：in 端被当作 from 时与 out 端交换。
  const swapped = connectPorts(
    scene,
    { equipment: basin.id, port: 'outlet' },
    { equipment: pump.id, port: 'suction' }
  )
  const second = swapped.scene.pipelines.at(-1)
  assert.equal(second.from.equipment, basin.id)
  assert.equal(second.to.equipment, pump.id)
})

test('不能连接同一设备，也不能连接两个输入端', () => {
  let scene = emptyIndustrialScene()
  const first = addEquipment(scene, 'basin')
  scene = first.scene
  const second = addEquipment(scene, 'basin')
  scene = second.scene
  assert.throws(
    () => connectPorts(scene, { equipment: first.id, port: 'inlet' }, { equipment: first.id, port: 'outlet' }),
    (error) => error.code === 'pipeline' && error.detail === 'self'
  )
  assert.throws(
    () => connectPorts(scene, { equipment: first.id, port: 'inlet' }, { equipment: second.id, port: 'inlet' }),
    (error) => error.code === 'pipeline' && error.detail === 'direction'
  )
})

test('复制设备得到唯一标识与附近合法落位', () => {
  let scene = emptyIndustrialScene()
  const added = addEquipment(scene, 'pump', { label: 'P-1', tag: 'P-1' })
  scene = added.scene
  const copy = duplicateEquipment(scene, added.id, { label: 'P-1 副本' })
  scene = copy.scene
  assert.notEqual(copy.id, added.id)
  assert.equal(scene.equipment.length, 2)
  assert.equal(scene.equipment.find((item) => item.id === copy.id)?.label, 'P-1 副本')
  validateIndustrialScene(scene, { allowEmpty: true })
})

test('删除设备会一并删除引用它的管线，删除管线不影响设备', () => {
  let scene = emptyIndustrialScene()
  const basin = addEquipment(scene, 'basin')
  scene = basin.scene
  const pump = addEquipment(scene, 'pump')
  scene = pump.scene
  const connected = connectPorts(scene, { equipment: pump.id, port: 'discharge' }, { equipment: basin.id, port: 'inlet' })
  scene = connected.scene
  scene = removePipeline(scene, connected.id)
  assert.equal(scene.pipelines.length, 0)
  assert.equal(scene.equipment.length, 2)
  const reconnected = connectPorts(scene, { equipment: pump.id, port: 'discharge' }, { equipment: basin.id, port: 'inlet' })
  scene = removeEquipment(reconnected.scene, pump.id)
  assert.equal(scene.equipment.length, 1)
  assert.equal(scene.pipelines.length, 0)
})

test('标识生成避开设备与管线共用命名空间', () => {
  const scene = emptyIndustrialScene()
  assert.equal(nextEntityId(scene, 'line'), 'line1')
  scene.equipment.push({
    id: 'line1', type: 'pump', label: '', tag: '', position: [0, 0.6, 0], rotation: 0,
    size: [1, 1, 1], color: '#ffffff', params: {}, ports: [], binding: {}
  })
  assert.equal(nextEntityId(scene, 'line'), 'line2')
})

test('厂区放不下时给出 site 错误而不是生成越界坐标', () => {
  const scene = emptyIndustrialScene()
  scene.site = { width: 4, depth: 4, grid: true }
  assert.throws(
    () => findPlacement(scene, [10, 4, 10]),
    (error) => error.code === 'site'
  )
})
