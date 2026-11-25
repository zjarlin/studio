import assert from 'node:assert/strict'
import test from 'node:test'
import {
  listSymbolComponents,
  registerSymbolComponents,
  resolveSymbolComponent,
  unregisterSymbolComponents
} from '../frontend/graphics/symbol-components.mjs'

test('注册的组件键可解析，未注册的返回 undefined', () => {
  const A = { name: 'A' }
  const B = { name: 'B' }
  registerSymbolComponents({ 'test-a': A, 'test-b': B })
  assert.equal(resolveSymbolComponent('test-a'), A)
  assert.equal(resolveSymbolComponent('missing'), undefined)
  assert.equal(resolveSymbolComponent(undefined), undefined)
  assert.deepEqual(listSymbolComponents().filter((key) => key.startsWith('test-')), ['test-a', 'test-b'])
  unregisterSymbolComponents(['test-a', 'test-b'])
  assert.equal(resolveSymbolComponent('test-a'), undefined)
})

test('重复键覆盖，空实现被忽略', () => {
  const first = { name: 'first' }
  const second = { name: 'second' }
  registerSymbolComponents({ 'test-override': first })
  registerSymbolComponents({ 'test-override': second, 'test-empty': undefined })
  assert.equal(resolveSymbolComponent('test-override'), second)
  assert.equal(resolveSymbolComponent('test-empty'), undefined)
  unregisterSymbolComponents(['test-override'])
})
