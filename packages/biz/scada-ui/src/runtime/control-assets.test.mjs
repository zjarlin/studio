import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateControlDocument, controlBlockRegistry } from '../../../../../lib/biz/scada/src/main/resources/scada-runtime/control-assets.mjs'
import { evaluateFbd } from '../../../../../lib/biz/scada/src/main/resources/scada-runtime/control-logic.mjs'
import { analyzeAssetGraph } from './assets.mjs'
import { planAssetImport } from '../../../../../lib/biz/scada/src/main/resources/scada-runtime/imports.mjs'

const document = () => ({ version: 1, fbd: { tags: [{ key: 'level', value: '80' }], blocks: [
  { id: 'high', type: 'GT', inputs: { a: '#level', b: '=60' } }
] }, sfc: { tags: [], steps: [{ id: 'idle', type: 'INITIAL' }], transitions: [] }, customBlocks: [] })

test('控制逻辑序列化、重载及跨项目引入保留声明与试算结果', () => {
  const content = JSON.parse(JSON.stringify(document()))
  assert.equal(validateControlDocument(content), true)
  const asset = { id: '1', kind: 'CONTROL_LOGIC', code: 'control_main', name: '主逻辑', revision: '1', content }
  const source = { assets: [asset], layout: {} }
  const before = structuredClone(source)
  const plan = planAssetImport(source, { assets: [], layout: {} }, { modules: ['controls'] }, [])
  assert.deepEqual(plan.conflicts, [])
  assert.equal(plan.accepted.controls, 1)
  assert.deepEqual(plan.assets[0].content, content)
  assert.deepEqual(source, before)
  assert.equal(evaluateFbd(plan.assets[0].content.fbd, { level: 80 }).outputs.high.Q, true)
  const duplicate = planAssetImport(source, source, { modules: ['controls'] }, [])
  assert.ok(duplicate.conflicts.length)
})

test('限幅自定义块在文档内重建，不污染其他项目或内置目录', () => {
  const content = document()
  content.customBlocks = [{ name: 'CLAMP', algorithm: 'CLAMP', inputs: ['in', 'low', 'high'], outputs: ['Q'] }]
  content.fbd.blocks = [{ id: 'limit', type: 'CLAMP', inputs: { in: '#level', low: '=0', high: '=100' } }]
  validateControlDocument(content)
  const registry = controlBlockRegistry(content.customBlocks)
  assert.equal(evaluateFbd(content.fbd, { level: 120 }, { registry }).outputs.limit.Q, 100)
  assert.equal(Object.hasOwn(controlBlockRegistry(), 'CLAMP'), false)
  assert.throws(() => evaluateFbd(content.fbd, { level: 120 }), /未知功能块/)
  content.customBlocks[0].algorithm = 'eval'
  assert.throws(() => validateControlDocument(content), /CLAMP/)
})

test('坏结构、超限、保留名称、悬空接线和外部动作都阻止保存或引入', () => {
  for (const mutate of [
    (value) => { value.version = 2 },
    (value) => { value.fbd.blocks[0].type = 'constructor' },
    (value) => { value.fbd.blocks[0].inputs.a = 'missing.Q' },
    (value) => { value.sfc.steps[0].actions = [{ type: 'DEVICE_WRITE' }] },
    (value) => { value.fbd.tags.push({ key: 'level', value: '0' }) },
    (value) => { value.sfc.transitions = [{ id: 't', from: 'missing', to: 'idle', condition: 'TRUE' }] },
    (value) => { value.fbd.blocks = Array(1001).fill(value.fbd.blocks[0]) }
  ]) {
    const content = document()
    mutate(content)
    assert.throws(() => validateControlDocument(content))
    const plan = planAssetImport({ assets: [{ id: '1', kind: 'CONTROL_LOGIC', code: 'bad', name: 'bad', revision: '1', content }], layout: {} }, { assets: [], layout: {} }, { modules: ['controls'] }, [])
    assert.ok(plan.conflicts.length)
    assert.equal(analyzeAssetGraph([{ id: '1', code: 'bad', name: 'bad', kind: 'CONTROL_LOGIC', content }]).missing.length, 1)
  }
})

const variable = (id, code, content) => ({ id, code, name: code, kind: 'VARIABLE', revision: '1', content })
const boundControl = () => {
  const content = document()
  content.fbd.tags[0].variableId = 'v2'
  return { id: 'control', code: 'main', name: '主逻辑', kind: 'CONTROL_LOGIC', revision: '1', content }
}

test('控制绑定形成稳定引用，跨项目引入自动包含表达式与函数的设备依赖', async () => {
  const { analyzeAssetReferences, previewControl, controlInputs } = await import('./assets.mjs')
  const control = boundControl()
  const assets = [control,
    variable('v1', 'raw', { source: 'DEVICE', type: 'number', deviceId: '99', key: 'level' }),
    variable('v2', 'level', { source: 'EXPRESSION', type: 'number', expression: 'Scale(raw)' }),
    { id: 'fn', code: 'Scale', name: '换算', kind: 'FUNCTION', content: { params: ['x'], body: 'Scale = x * 2', returns: 'number' } },
    variable('unrelated', 'other', { source: 'DEVICE', type: 'number', deviceId: '100', key: 'level' })]
  assert.deepEqual(analyzeAssetReferences(assets).references.filter((edge) => edge.sourceId === control.id), [{ sourceId: 'control', targetId: 'v2' }])
  assert.deepEqual(controlInputs(control, assets, 'fbd').map((asset) => asset.id).sort(), ['v1', 'v2'])
  const plan = planAssetImport({ assets, layout: {} }, { assets: [], layout: {} }, { modules: ['controls'], bindings: [{ sourceDeviceId: '99', sourceKey: 'level', deviceId: '199', key: 'level' }] }, ['199'])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.assets.map((asset) => asset.id).sort(), ['control', 'fn', 'v1', 'v2'])
  const result = previewControl(control, assets, { '99': [{ sample: { key: 'level', value: 40, quality: 'OK', sourceTimeMillis: 1000 } }] }, 1000, 'fbd')
  assert.equal(result.quality, 'GOOD')
  assert.equal(result.value.outputs.high.Q, true)
  assert.equal(result.inputs.find((input) => input.id === 'v2').value, 80)
  assert.deepEqual(controlInputs(control, assets, 'sfc'), [])
})

test('绑定缺失、绑定非变量与坏质量阻止试算，不用常量替代实际点值', async () => {
  const { previewControl, analyzeAssetReferences } = await import('./assets.mjs')
  const control = boundControl()
  assert.ok(analyzeAssetGraph([control]).missing.some((item) => item.message.includes('v2')))
  assert.ok(analyzeAssetReferences([control]).issues.some((item) => item.message.includes('v2')))
  assert.throws(() => previewControl(control, [control], {}, 1000, 'fbd'), /不存在/)
  const device = variable('v2', 'level', { source: 'DEVICE', type: 'number', deviceId: '99', key: 'level', maxAgeMillis: 1000 })
  for (const [observations, quality] of [
    [{}, 'MISSING'],
    [{ '99': [{ sample: { key: 'level', value: 80, quality: 'BAD', sourceTimeMillis: 10000 } }] }, 'BAD'],
    [{ '99': [{ sample: { key: 'level', value: 80, quality: 'OK', sourceTimeMillis: 1 } }] }, 'STALE']
  ]) {
    const result = previewControl(control, [control, device], observations, 10000, 'fbd')
    assert.equal(result.quality, quality)
    assert.equal(result.value, null)
  }
  const wrong = { ...device, kind: 'SCRIPT', content: { source: '' } }
  assert.throws(() => previewControl(control, [control, wrong], {}, 1000, 'fbd'), /只能绑定/)
  control.content.fbd.tags[0].variableId = ''
  assert.throws(() => validateControlDocument(control.content), /稳定身份/)
})

test('顺序图使用项目变量推进，临时状态仅接受当前图中的步', async () => {
  const { previewControl } = await import('./assets.mjs')
  const control = boundControl()
  control.content.sfc = { tags: [{ key: 'run', value: 'false', variableId: 'v2' }], steps: [{ id: 'idle', type: 'INITIAL' }, { id: 'running' }], transitions: [{ id: 'start', from: 'idle', to: 'running', condition: '#run' }] }
  const assets = [control, variable('v2', 'run', { source: 'INTERNAL', type: 'boolean', value: true })]
  const first = previewControl(control, assets, {}, 1000, 'sfc', null, true)
  assert.deepEqual(first.value.active, ['running'])
  assert.deepEqual(previewControl(control, assets, {}, 1001, 'sfc', first.value, true).value.active, ['running'])
  assert.throws(() => previewControl(control, assets, {}, 1000, 'sfc', { active: ['foreign'] }), /状态不合法/)
})
