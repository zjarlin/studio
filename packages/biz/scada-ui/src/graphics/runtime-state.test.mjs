import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRuntimeState,
  matchesVisibleWhen,
  normalizeVisibleWhen
} from './runtime-state.mjs'

test('显示条件归一化：比较方式、真值判断与非法输入', () => {
  assert.deepEqual(normalizeVisibleWhen({ key: 'popup', operator: 'truthy' }), {
    key: 'popup',
    operator: 'truthy'
  })
  assert.deepEqual(normalizeVisibleWhen({ key: 'level', value: 3 }), {
    key: 'level',
    operator: 'eq',
    value: 3
  })
  assert.equal(normalizeVisibleWhen(null), undefined)
  for (const invalid of [
    {},
    { key: '1bad' },
    { key: 'ok', operator: 'between', value: 1 },
    { key: 'ok', operator: 'eq' },
    { key: 'ok', operator: 'truthy', value: true },
    { key: 'ok', value: Number.NaN },
    { key: 'ok', value: { nested: true } },
    { key: 'ok', value: 'x'.repeat(2001) },
    { key: 'ok', operator: 'eq', value: 1, extra: 1 }
  ]) {
    assert.throws(() => normalizeVisibleWhen(invalid))
  }
})

test('比较语义：未设置的状态键不满足任何条件，除非条件本身不存在', () => {
  assert.equal(matchesVisibleWhen(undefined, {}), true)
  const state = { popup: true, level: 7, mode: 'auto' }
  assert.equal(matchesVisibleWhen({ key: 'popup', operator: 'truthy' }, state), true)
  assert.equal(matchesVisibleWhen({ key: 'missing', operator: 'falsy' }, state), true)
  assert.equal(matchesVisibleWhen({ key: 'missing', operator: 'eq', value: false }, state), false)
  assert.equal(matchesVisibleWhen({ key: 'level', operator: 'gte', value: 7 }, state), true)
  assert.equal(matchesVisibleWhen({ key: 'level', operator: 'gt', value: 7 }, state), false)
  assert.equal(matchesVisibleWhen({ key: 'level', operator: 'lt', value: '8' }, state), false)
  assert.equal(matchesVisibleWhen({ key: 'mode', operator: 'ne', value: 'manual' }, state), true)
  assert.equal(matchesVisibleWhen({ key: 'mode', operator: 'eq', value: 'AUTO' }, state), false)
})

test('状态表：set 去重、toggle 默认 false、merge 与 clear 通知一次', () => {
  const table = createRuntimeState()
  const seen = []
  const stop = table.subscribe((values) => seen.push({ ...values }))
  assert.equal(table.set('popup', false), true)
  assert.equal(table.set('popup', false), false)
  assert.equal(table.toggle('popup'), true)
  assert.deepEqual(table.get(), { popup: true })
  assert.equal(table.toggle('drawer'), true)
  assert.deepEqual(table.get(), { popup: true, drawer: true })
  assert.equal(table.merge({ level: 3, mode: 'auto' }), true)
  assert.equal(table.merge({ level: 3 }), false)
  assert.deepEqual(table.get(), { popup: true, drawer: true, level: 3, mode: 'auto' })
  stop()
  table.clear()
  assert.deepEqual(table.get(), {})
  // 取消订阅后不再收到通知。
  assert.equal(seen.length, 4)
  assert.deepEqual(seen[3], { popup: true, drawer: true, level: 3, mode: 'auto' })
  for (const bad of [
    () => table.set('1bad', true),
    () => table.set('ok', Number.POSITIVE_INFINITY),
    () => table.set('ok', 'x'.repeat(2001)),
    () => table.merge([])
  ]) {
    assert.throws(bad)
  }
})
