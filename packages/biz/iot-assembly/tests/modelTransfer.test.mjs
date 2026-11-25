import test from 'node:test'
import assert from 'node:assert/strict'
import { modelFileName, modelKeyFromFileName, sanitizeModelKey, isValidModelKey } from '../frontend/views/iot/assembly/thing-model/modelTransfer.mjs'

test('模型键清洗与后端规则一致', () => {
  assert.equal(sanitizeModelKey('三相电表'), 'importedModel')
  assert.equal(sanitizeModelKey('power meter'), 'power_meter')
  assert.equal(sanitizeModelKey('3 phase meter'), '_3_phase_meter')
  assert.equal(sanitizeModelKey('__meter__'), '_meter')
  assert.equal(sanitizeModelKey(''), 'importedModel')
})

test('导出文件名带模型键与版本', () => {
  assert.equal(modelFileName('meter', 3), 'meter.v3.tm.json')
  assert.equal(modelFileName('meter', 0), 'meter.tm.json')
})

test('导入文件名还原模型键', () => {
  assert.equal(modelKeyFromFileName('powerMeter.v2.tm.json'), 'powerMeter')
  assert.equal(modelKeyFromFileName('power meter.json'), 'power_meter')
  assert.equal(modelKeyFromFileName('9lives.tm.json'), '_9lives')
})

test('合法模型键判断', () => {
  assert.equal(isValidModelKey('meter_1'), true)
  assert.equal(isValidModelKey('_meter-1.a'), true)
  assert.equal(isValidModelKey('3meter'), false)
  assert.equal(isValidModelKey(''), false)
  assert.equal(isValidModelKey('模型a'), false)
  assert.equal(isValidModelKey('a'.repeat(128)), true)
  assert.equal(isValidModelKey('a'.repeat(129)), false)
})
