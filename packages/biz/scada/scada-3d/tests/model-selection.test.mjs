import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelUnavailableInCatalog } from '../frontend/views/scada/text-to-3d/model-selection.mjs'

test('目录为空表示「没拿到」，不判定模型缺失', () => {
  assert.equal(modelUnavailableInCatalog('gpt-5.4-mini', []), false)
  assert.equal(modelUnavailableInCatalog('gpt-5.4-mini', undefined), false)
})

test('模型在目录里不告警', () => {
  assert.equal(modelUnavailableInCatalog('auto', [{ id: 'auto' }, { id: 'gpt' }]), false)
})

test('模型不在非空目录里告警；空模型名不告警', () => {
  assert.equal(modelUnavailableInCatalog('gpt-5.4-mini', [{ id: 'auto' }, { id: 'gpt' }]), true)
  assert.equal(modelUnavailableInCatalog('   ', [{ id: 'auto' }]), false)
})

test('目录项 id 前后空白不影响匹配', () => {
  assert.equal(modelUnavailableInCatalog('auto', [{ id: ' auto ' }]), false)
})
