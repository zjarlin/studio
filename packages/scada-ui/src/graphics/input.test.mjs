import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeShapeInputValue, validateShapeInput } from './input.mjs'

test('数值输入限定量程、安全区、步长、优先级与滑动方向', () => {
  const input = validateShapeInput({
    mode: 'slider', valueType: 'number', direction: 'vertical', minimum: 0, maximum: 100,
    step: 0.5, safeMinimum: 10, safeMaximum: 90, travel: 320, priority: 80, confirm: true
  })
  assert.equal(normalizeShapeInputValue(21.24, input), 21)
  assert.equal(normalizeShapeInputValue('21.26', input), 21.5)
  assert.equal(normalizeShapeInputValue(21.25, input), 21.5)
  assert.throws(() => normalizeShapeInputValue(9, input), /shapeInputOutsideSafeRange/)
  assert.throws(() => normalizeShapeInputValue(91, input), /shapeInputOutsideSafeRange/)
})

test('离散和字符串输入不接受数值量程，滑动杆只支持数值', () => {
  const discrete = validateShapeInput({ mode: 'value', valueType: 'boolean', priority: 1 })
  assert.equal(normalizeShapeInputValue('true', discrete), true)
  assert.equal(normalizeShapeInputValue(0, discrete), false)
  const string = validateShapeInput({ mode: 'value', valueType: 'string', confirm: false })
  assert.equal(normalizeShapeInputValue('启动泵组', string), '启动泵组')
  assert.throws(() => validateShapeInput({ mode: 'slider', valueType: 'boolean' }), /invalidShapeInput/)
  assert.throws(() => validateShapeInput({ mode: 'value', valueType: 'string', minimum: 0 }), /invalidShapeInput/)
})

test('交互输入协议拒绝未知字段和不安全范围', () => {
  for (const value of [
    { mode: 'script' },
    { mode: 'value', valueType: 'number', minimum: 10, maximum: 1 },
    { mode: 'value', valueType: 'number', minimum: 0, maximum: 10, safeMinimum: -1 },
    { mode: 'value', valueType: 'number', priority: 256 },
    { mode: 'value', valueType: 'number', travel: 20 },
    { mode: 'value', valueType: 'number', confirm: 'yes' },
    { mode: 'value', valueType: 'number', html: '<script>' }
  ]) assert.throws(() => validateShapeInput(value), /invalidShapeInput/)
})
