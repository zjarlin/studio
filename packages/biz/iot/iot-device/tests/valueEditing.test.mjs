import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  exactIntegerTextAt,
  jsonTokenText,
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers
} from '@zjarlin/json-kit/shared'

import {
  numericTextOf,
  numericTokenValue
} from '../frontend/views/iot/assembly/observations/valueEditing.ts'

test('安全整数继续走数值控件，显示文本不带浮点误差', () => {
  assert.deepEqual(numericTextOf(0), { text: false, value: '0' })
  assert.deepEqual(numericTextOf(-42), { text: false, value: '-42' })
  assert.deepEqual(numericTextOf(9007199254740991), {
    text: false,
    value: '9007199254740991'
  })
})

test('超出安全范围的数按原文走文本框，不经 Number 再格式化', () => {
  assert.deepEqual(numericTextOf(9007199254740992), {
    text: true,
    value: '9007199254740992'
  })
  assert.deepEqual(numericTextOf(JSON.rawJSON('9007199254740993')), {
    text: true,
    value: '9007199254740993'
  })
  assert.equal(numericTextOf(undefined), undefined)
  assert.equal(numericTextOf(true), undefined)
})

test('文本输入：大整数保留 JSON 数字原文，普通数交回 number', () => {
  assert.equal(numericTokenValue('42'), 42)
  assert.equal(numericTokenValue(' 42 '), 42)
  const big = numericTokenValue('9007199254740993')
  assert.equal(jsonTokenText(big), '9007199254740993')
  const negative = numericTokenValue('-9007199254740993')
  assert.equal(jsonTokenText(negative), '-9007199254740993')
  assert.equal(numericTokenValue('1.5'), 1.5)
  assert.equal(numericTokenValue('1e3'), 1000)
})

test('编辑大整数后序列化仍是裸数字，不是字符串', () => {
  const value = numericTokenValue('9007199254740993')
  const text = stringifyJsonPreservingIntegers({ value })
  assert.equal(text, '{"value":9007199254740993}')
})

test('文本输入拒绝非数字文本，避免把非法值写进事件阈值', () => {
  assert.equal(numericTokenValue('abc'), undefined)
  assert.equal(numericTokenValue('12px'), undefined)
  assert.equal(numericTokenValue(''), undefined)
  assert.equal(numericTokenValue('Infinity'), undefined)
  assert.equal(numericTokenValue('NaN'), undefined)
})

test('读回的 19 位阈值按旁表原文显示，而不是显示舍入值', () => {
  const text = '{"events":[{"condition":{"propertyKey":"level","operator":"GREATER","value":9007199254740993}}]}'
  const parsed = parseJsonPreservingIntegers(text)
  const condition = parsed.events[0].condition
  const exact = exactIntegerTextAt(condition, 'value')
  assert.equal(exact, '9007199254740993')
  assert.deepEqual(numericTextOf(condition.value, exact), {
    text: true,
    value: '9007199254740993'
  })
})

test('没有旁表原文时仍明确标记为文本编辑，不静默套用舍入值', () => {
  assert.deepEqual(numericTextOf(9007199254740992), {
    text: true,
    value: '9007199254740992'
  })
})
