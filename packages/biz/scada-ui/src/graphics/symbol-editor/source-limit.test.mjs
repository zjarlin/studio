import assert from 'node:assert/strict'
import test from 'node:test'
import { SYMBOL_SOURCE_LIMIT, sourceUsage } from './source-limit.mjs'

test('上限来自 canvas-kernel 的单一事实源', () => {
  assert.equal(SYMBOL_SOURCE_LIMIT, 1024 * 1024)
  assert.equal(sourceUsage('').limit, SYMBOL_SOURCE_LIMIT)
})

test('页眉显示已用与上限，接近上限时才提醒', () => {
  assert.deepEqual(
    { over: sourceUsage('abc').over, near: sourceUsage('abc').near, label: sourceUsage('abc').label },
    { over: false, near: false, label: '3 / 1048576 字符' }
  )
  const nearLimit = sourceUsage('x'.repeat(SYMBOL_SOURCE_LIMIT * 0.9))
  assert.equal(nearLimit.near, true)
  assert.equal(nearLimit.over, false)
  const over = sourceUsage('x'.repeat(SYMBOL_SOURCE_LIMIT + 1))
  assert.equal(over.over, true)
  assert.equal(over.near, false)
  assert.match(sourceUsage('').title, /1048576 个字符（1 MiB）/)
})
