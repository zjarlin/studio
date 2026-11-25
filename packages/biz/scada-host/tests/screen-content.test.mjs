import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSET_LIMIT_BYTES,
  INDUSTRIAL_HINT_BYTES,
  applyIndustrialScene,
  applyOptionalField,
  byteSize,
  mappingOverride,
  measureContent,
  withDrawingContent
} from '../frontend/workspace/screen-content.mjs'

const drawing = (width = 1440, height = 900) => ({
  version: 1,
  width,
  height,
  nodes: [],
  connections: [],
  shapes: []
})

const scene = (equipment = 1) => ({
  dsl: 'industrial-scene',
  version: 1,
  name: '测试场景',
  site: { width: 20, depth: 12, grid: true },
  levels: [],
  media: [],
  equipment: Array.from({ length: equipment }, (_, index) => ({ id: `e_${index}` })),
  pipelines: []
})

test('写图纸保留画面里其余字段，并同步画布尺寸', () => {
  const content = {
    id: 'screen_a',
    name: '工艺画面',
    type: 'drawing',
    profile: { width: 800, height: 600 },
    items: { a: 1 },
    variables: { v: 'x' },
    scadaDrawing: drawing(800, 600)
  }
  const next = withDrawingContent(content, drawing(1920, 1080))
  assert.equal(next.id, 'screen_a')
  assert.equal(next.name, '工艺画面')
  assert.deepEqual(next.items, { a: 1 })
  assert.deepEqual(next.profile, { width: 1920, height: 1080 })
  assert.equal(next.scadaDrawing.width, 1920)
  // 不改入参
  assert.equal(content.scadaDrawing.width, 800)
})

test('没传 3D 场景时保留资产里已有的一份', () => {
  const content = { id: 's', name: 'n', industrialScene: scene(2) }
  const next = withDrawingContent(content, drawing())
  assert.equal(next.industrialScene.equipment.length, 2)
})

test('传对象覆盖、传 null 清空、传 undefined 保留', () => {
  const base = () => ({ id: 's', name: 'n', industrialScene: scene(1) })

  const replaced = withDrawingContent(base(), drawing(), { industrialScene: scene(3) })
  assert.equal(replaced.industrialScene.equipment.length, 3)

  const cleared = withDrawingContent(base(), drawing(), { industrialScene: null })
  assert.equal('industrialScene' in cleared, false)

  const kept = withDrawingContent(base(), drawing(), { industrialScene: undefined })
  assert.equal(kept.industrialScene.equipment.length, 1)
})

test('写进去的场景是副本，外部再改不影响资产内容', () => {
  const incoming = scene(1)
  const next = withDrawingContent({}, drawing(), { industrialScene: incoming })
  incoming.equipment.push({ id: 'leak' })
  assert.equal(next.industrialScene.equipment.length, 1)
})

test('名称可选覆盖', () => {
  const next = withDrawingContent({ name: '旧名' }, drawing(), { name: '新名' })
  assert.equal(next.name, '新名')
})

test('体积按 UTF-8 字节核算，超过 4 MiB 判为超限', () => {
  // JSON 序列化会加引号：汉字 3 字节 + 两个引号，字符数 3 但字节数 5。
  assert.equal(byteSize('中'), 5)
  assert.equal(byteSize('ab'.repeat(50)), 102)
  const big = { scadaDrawing: drawing(), pad: 'x'.repeat(ASSET_LIMIT_BYTES) }
  const measured = measureContent(big)
  assert.equal(measured.overLimit, true)
  assert.equal(measured.overHint, false)
})

test('3D 场景超过 2 MiB 只提示，不判超限', () => {
  const content = {
    scadaDrawing: drawing(),
    industrialScene: { dsl: 'industrial-scene', pad: 'x'.repeat(INDUSTRIAL_HINT_BYTES) }
  }
  const measured = measureContent(content)
  assert.equal(measured.overHint, true)
  assert.equal(measured.overLimit, content.scadaDrawing ? false : true)
  assert.ok(measured.scene > INDUSTRIAL_HINT_BYTES)
  assert.ok(measured.total > measured.scene)
})

test('正常画面两项都不过线', () => {
  const measured = measureContent({ scadaDrawing: drawing(), industrialScene: scene(4) })
  assert.deepEqual(
    { overLimit: measured.overLimit, overHint: measured.overHint },
    { overLimit: false, overHint: false }
  )
})

test('图元→设备族映射三态：省略保留、对象覆盖、null 清空', () => {
  const base = () => ({ id: 's', name: 'n', industrialMapping: { 'centrifugal-pump': 'valve' } })
  assert.deepEqual(withDrawingContent(base(), drawing()).industrialMapping, {
    'centrifugal-pump': 'valve'
  })
  assert.deepEqual(
    withDrawingContent(base(), drawing(), { industrialMapping: { 'gate-valve': 'pump' } })
      .industrialMapping,
    { 'gate-valve': 'pump' }
  )
  assert.equal(
    'industrialMapping' in withDrawingContent(base(), drawing(), { industrialMapping: null }),
    false
  )
})

test('applyOptionalField 与工业场景共用同一套三态语义', () => {
  const target = { id: 'x', foo: { a: 1 } }
  assert.equal(applyOptionalField(target, 'foo', undefined), target)
  assert.deepEqual(applyOptionalField(target, 'foo', undefined).foo, { a: 1 })
  assert.equal('foo' in applyOptionalField(target, 'foo', null), false)
  assert.deepEqual(applyOptionalField(target, 'foo', { b: 2 }).foo, { b: 2 })
  // 写入的是副本
  const incoming = { b: 2 }
  const next = applyOptionalField(target, 'foo', incoming)
  incoming.b = 3
  assert.equal(next.foo.b, 2)
})

test('mappingOverride 只留与默认值不同的项，没差异时给 null', () => {
  const defaults = { 'centrifugal-pump': 'pump', 'gate-valve': 'valve' }
  assert.equal(mappingOverride(undefined, defaults), null)
  assert.equal(mappingOverride({}, defaults), null)
  assert.equal(mappingOverride({ 'centrifugal-pump': 'pump' }, defaults), null)
  assert.deepEqual(mappingOverride({ 'centrifugal-pump': 'tank', 'gate-valve': 'valve' }, defaults), {
    'centrifugal-pump': 'tank'
  })
})

test('applyIndustrialScene 只处理三态，不改原对象', () => {
  const target = { id: 'x', industrialScene: scene(1) }
  const kept = applyIndustrialScene(target, undefined)
  assert.equal(kept, target)
  assert.equal(kept.industrialScene.equipment.length, 1)
})
