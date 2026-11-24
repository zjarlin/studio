import assert from 'node:assert/strict'
import test from 'node:test'

import { flattenMessages } from '../frontend/flatten.mjs'

test('嵌套对象摊成整串键', () => {
  const flat = flattenMessages(
    { states: { RUNNING: '采集正常' }, title: '协议接入' },
    'iotAssembly'
  )
  assert.deepEqual(flat, {
    'iotAssembly.states.RUNNING': '采集正常',
    'iotAssembly.title': '协议接入'
  })
})

test('不带前缀时就是键本身', () => {
  assert.deepEqual(flattenMessages({ ok: '确定' }), { ok: '确定' })
})

test('数组按值保留，不当子树继续展开', () => {
  assert.deepEqual(flattenMessages({ list: [1, 2] }), { list: '1,2' })
})

test('空值与 null 不产出键', () => {
  assert.deepEqual(flattenMessages({ a: '', b: null, c: undefined }), { a: '' })
})

test('深层子树逐级拼接点号路径', () => {
  assert.deepEqual(flattenMessages({ a: { b: { c: 'x' } } }), { 'a.b.c': 'x' })
})
