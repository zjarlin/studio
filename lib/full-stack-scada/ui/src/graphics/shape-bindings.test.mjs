import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDrawingCommands, emptyScene, validateScene } from './scene.mjs'
import { drawingReadings } from './runtime.mjs'
import {
  analyzeAssetGraph,
  analyzeAssetReferences,
  traceAssetReferences
} from '../runtime/assets.mjs'
import { planAssetImport } from '../../../src/main/resources/scada-runtime/imports.mjs'

const binding = {
  variableId: '1',
  decimals: 1,
  unit: '℃',
  maxAgeMillis: 1000,
  runningValue: '1',
  alarmValue: ''
}
const scene = () =>
  applyDrawingCommands(emptyScene(), [
    {
      op: 'addShape',
      shape: {
        id: 'temperature',
        kind: 'text',
        x: 10,
        y: 20,
        text: '温度',
        binding
      }
    },
    { op: 'addShape', shape: { id: 'frame', kind: 'rectangle', x: 0, y: 0 } }
  ])
const variable = {
  id: '1',
  code: 'temperature',
  name: '温度',
  kind: 'VARIABLE',
  revision: '1',
  content: { source: 'INTERNAL', type: 'number', value: 21 }
}
const screen = () => ({
  id: '2',
  code: 'screen',
  name: '画面',
  kind: 'SCREEN',
  revision: '1',
  content: { scadaDrawing: scene() }
})

test('基本形状绑定通过指令和图纸往返，解除后不保留运行值，非法绑定保持原图', () => {
  const original = scene()
  const restored = validateScene(JSON.parse(JSON.stringify(original)))
  assert.equal(restored.shapes[0].binding.variableId, '1')
  const next = applyDrawingCommands(restored, [
    {
      op: 'updateShape',
      id: 'temperature',
      patch: {
        binding: {
          ...binding,
          variableId: undefined,
          deviceId: 'd1',
          key: 't'
        }
      }
    }
  ])
  assert.equal(next.shapes[0].binding.deviceId, 'd1')
  const unbound = applyDrawingCommands(next, [
    { op: 'updateShape', id: 'temperature', patch: { binding: undefined } }
  ])
  assert.equal(unbound.shapes[0].binding, undefined)
  assert.equal(unbound.shapes[0].text, '温度')
  assert.throws(() =>
    applyDrawingCommands(original, [
      {
        op: 'updateShape',
        id: 'temperature',
        patch: { binding: { variableId: '' } }
      }
    ])
  )
  assert.equal(original.shapes[0].binding.variableId, '1')
})

test('形状读数沿用变量质量与新鲜度，不把断线、过期、未来采样变成零', () => {
  const reading = { id: '1', value: 21.25, quality: 'GOOD', sampledAt: 10000 }
  const read = (value = reading, now = 10001) =>
    drawingReadings(scene(), {}, now, [value]).temperature
  assert.equal(read().text, '21.3 ℃')
  assert.equal(read().value, 21.25)
  assert.equal(read({ ...reading, quality: 'BAD' }).status, 'bad')
  assert.equal(read(reading, 12000).status, 'stale')
  assert.equal(read({ ...reading, sampledAt: 13000 }).status, 'stale')
  assert.equal(read({ ...reading, value: null }).status, 'missing')
  assert.equal(drawingReadings(scene(), {}, 10001, []).temperature.status, 'missing')
  assert.equal(drawingReadings(scene(), {}, 10001, [reading]).frame.status, 'unbound')
  assert.equal(scene().shapes[0].text, '温度')
})

test('形状变量进入使用方、悬空引用与跨项目依赖引入计划', () => {
  const assets = [variable, screen()]
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(analysis.issues, [])
  assert.ok(analysis.references.some((ref) => ref.sourceId === '2' && ref.targetId === '1'))
  assert.ok(traceAssetReferences(analysis, '1').dependents.length)
  assert.ok(analyzeAssetReferences([screen()]).issues.length)
  assert.ok(analyzeAssetGraph([screen()]).missing.length)
  const plan = planAssetImport(
    { assets, layout: {} },
    { assets: [], layout: {} },
    { modules: ['views'] },
    []
  )
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((asset) => asset.id)), new Set(['2', '1']))
})

test('直接绑定设备的形状必须显式映射目标点位，来源图纸保持不变', () => {
  const source = screen()
  source.content.scadaDrawing.shapes[0].binding = { deviceId: '99', key: 't' }
  const before = structuredClone(source)
  const plan = (bindings = []) =>
    planAssetImport(
      { assets: [source], layout: {} },
      { assets: [], layout: {} },
      { modules: ['views'], bindings },
      ['88']
    )
  assert.ok(plan().conflicts.length)
  const mapped = plan([{ sourceDeviceId: '99', sourceKey: 't', deviceId: '88', key: 'sensor.t' }])
  assert.deepEqual(mapped.conflicts, [])
  assert.equal(mapped.assets[0].content.scadaDrawing.shapes[0].binding.deviceId, '88')
  assert.deepEqual(source, before)
})
