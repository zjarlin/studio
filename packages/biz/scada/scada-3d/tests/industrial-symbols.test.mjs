import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { emptyIndustrialScene, validateIndustrialScene, validateIndustrialSymbol } from '../../scada-kernel/frontend/protocol/industrial-scene-dsl.mjs'
import { compileIndustrialSource, STARTER_SOURCE } from '../frontend/graphics/industrial-symbols/source.mjs'
import { addEquipment, duplicateEquipment } from '../frontend/views/scada/text-to-3d/industrial/authoring.mjs'
import { buildIndustrialScene, disposeIndustrialScene } from '../frontend/views/scada/text-to-3d/industrial/compile.mjs'

const size = [3, 4, 3]
const attributes = { color: '#127788', type: 'tank', size }
const definition = (source = STARTER_SOURCE) => validateIndustrialSymbol({ ...attributes, ...compileIndustrialSource(source, size) })
const place = recipe => addEquipment(emptyIndustrialScene(), 'tank', {
  symbol: { code: 'custom_mix', revision: '7', definition: recipe }
})
const group = children => `<template><Group>${children}</Group></template>`
const options = { labels: false, grid: false, ground: false }

test('声明式 Vue 图元：只保留可回放的几何与端口，复制后实例互不影响', () => {
  const input = definition()
  assert.deepEqual(input.visual.shapes.map(shape => shape.type), ['Cylinder', 'Cylinder', 'Cylinder', 'Motor'])
  const original = place(input)
  const copy = duplicateEquipment(original.scene, original.id)
  const scene = validateIndustrialScene(JSON.parse(JSON.stringify(copy.scene)))
  const [first, second] = scene.equipment
  assert.deepEqual(first.symbol, { code: 'custom_mix', revision: '7', visual: input.visual })
  assert.doesNotMatch(JSON.stringify(scene), /defineProps|<template>/)
  assert.deepEqual(first.ports.map(port => port.id), ['inlet', 'outlet'])
  assert.ok(first.ports.every(port => scene.media.some(medium => medium.id === port.medium)))
  second.symbol.visual.running = false
  second.size[0] *= 2
  const root = buildIndustrialScene(THREE, scene, options)
  const [active, idle] = root.children.map(item => item.children[0])
  assert.equal(active.children[0].material.color.getHexString(), '127788')
  assert.notEqual(active.children[0].material, idle.children[0].material)
  assert.equal(active.children.at(-1).children.at(-1).userData.spinning, true)
  assert.equal(idle.children.at(-1).children.at(-1).userData.spinning, false)
  assert.equal(idle.scale.x, 2)
  assert.equal(active.scale.x, 1)
  disposeIndustrialScene(root)
})

test('只解析受支持的声明，不执行脚本、事件、插值或外部引入', () => {
  for (const invalid of [
    STARTER_SOURCE.replace('defineProps', 'throw Error("executed");defineProps'),
    `<script src="./external.js"></script>${group('<Box/>')}`,
    group('<Box @click="go()"/>'), group('<Box :size="getSize()"/>'), group('<Box v-if="running"/>'),
    group('<Sphere :position="[0,1]" />'), group('<Cylinder radius="0"/>'), group('{{ color }}'),
    group('<Unknown/>'), group('<Box url="external"/>'), group('<Motor :running="false"/>'),
    group('<Box/>'.repeat(65)), group('<Box/><Port name="inlet"/><Port name="inlet"/>')
  ]) {
    assert.throws(() => definition(invalid), error => error.message !== 'executed')
  }
})

test('图元快照禁止携带源码、无效版本、任意模型地址和非法几何', () => {
  const { scene } = place(definition(group('<Box :rotation="[0,45,0]"/><Sphere/>')))
  const { symbol } = scene.equipment[0]
  assert.equal(symbol.visual.shapes[0].rotation[1], 45)
  for (const patch of [
    { source: STARTER_SOURCE }, { revision: 'latest' }, { code: '' },
    { visual: { kind: 'glb', modelId: 'https://example.com/test.glb' } },
    { visual: { kind: 'glb', modelId: 'glb/../external.glb' } },
    { visual: { ...symbol.visual, shapes: [{ ...symbol.visual.shapes[0], spin: true }] } }
  ]) {
    assert.throws(() => validateIndustrialScene({ ...scene, equipment: [{ ...scene.equipment[0], symbol: { ...symbol, ...patch } }] }))
  }
})

test('GLB 实例与原模型分离，按三轴尺寸归一，模型缺失不回退为内置设备', () => {
  const modelId = 'glb/tank/sample.glb'
  const { scene } = place({ ...attributes, visual: { kind: 'glb', modelId } })
  assert.throws(() => buildIndustrialScene(THREE, scene, options), /GLB/)
  const model = new THREE.Group()
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial())
  const disposed = []
  mesh.material.map = new THREE.Texture()
  mesh.material.map.addEventListener('dispose', () => disposed.push('texture'))
  mesh.geometry.addEventListener('dispose', () => disposed.push('geometry'))
  mesh.position.x = 9
  model.add(mesh)
  const root = buildIndustrialScene(THREE, scene, { ...options, models: new Map([[modelId, model]]) })
  const bounds = new THREE.Box3().setFromObject(root)
  assert.deepEqual(bounds.getSize(new THREE.Vector3()).toArray(), size)
  assert.deepEqual(bounds.getCenter(new THREE.Vector3()).toArray(), scene.equipment[0].position)
  assert.notEqual(root.getObjectByProperty('isMesh', true).material, mesh.material)
  assert.equal(model.position.x, 0)
  disposeIndustrialScene(root)
  assert.deepEqual(disposed, [])
  disposeIndustrialScene(model)
  assert.deepEqual(disposed, ['geometry', 'texture'])
})

test('参数化图元保留设备族端口，旧版设备不添加快照字段', () => {
  const stored = place({ ...attributes, visual: { kind: 'preset' } }).scene.equipment[0]
  const legacy = addEquipment(emptyIndustrialScene(), 'tank').scene.equipment[0]
  assert.deepEqual(stored.ports, legacy.ports)
  assert.equal(stored.symbol.visual.kind, 'preset')
  assert.equal('symbol' in legacy, false)
})
