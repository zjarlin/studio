import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateControlDocument, controlBlockRegistry } from '../../../src/main/resources/scada-runtime/control-assets.mjs'
import { evaluateFbd } from '../../../src/main/resources/scada-runtime/control-logic.mjs'
import { analyzeAssetGraph } from './assets.mjs'
import { planAssetImport } from '../../../src/main/resources/scada-runtime/imports.mjs'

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
