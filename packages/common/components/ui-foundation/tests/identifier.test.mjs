// 标识拼装规则的行为契约：中文名先由调用方切成拼音音节，本包只负责「怎么拼」。
// 断言钉住三件事：camelCase 形状、数字开头补下划线、重名加序号且不破坏既有值。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { IDENTIFIER_MAX_LENGTH, identifierFromTokens, uniqueIdentifier } from '../frontend/value/identifier.ts'

test('拼音音节拼成 camelCase', () => {
  assert.equal(identifierFromTokens(['wen', 'du']), 'wenDu')
  assert.equal(identifierFromTokens(['san', 'xiang', 'dian', 'biao']), 'sanXiangDianBiao')
  assert.equal(identifierFromTokens(['she', 'bei', 'mo', 'xing']), 'sheBeiMoXing')
})

test('单个词保持首字母小写，不把已有驼峰拆开', () => {
  assert.equal(identifierFromTokens(['temperature']), 'temperature')
  assert.equal(identifierFromTokens(['powerMeter']), 'powerMeter')
  assert.equal(identifierFromTokens(['Power', 'Meter']), 'powerMeter')
})

test('全大写缩写整词转小写，不产出 dN100 这类读不出的形状', () => {
  assert.equal(identifierFromTokens(['DN100 ', 'shui', 'biao']), 'dn100ShuiBiao')
  assert.equal(identifierFromTokens(['PT', 'dian', 'ya']), 'ptDianYa')
})

test('词元内部的符号按分隔处理，空词被丢弃', () => {
  // 单字母词在后面也是「首字母大写」，所以是 aBCD 而不是 aBCd。
  assert.equal(identifierFromTokens(['a-b_c', 'd']), 'aBCD')
  assert.equal(identifierFromTokens(['', '  ', 'wen']), 'wen')
})

test('数字开头补下划线；全无可用字符时返回空串由调用方决定文案', () => {
  assert.equal(identifierFromTokens(['1', 'hao', 'beng']), '_1HaoBeng')
  assert.equal(identifierFromTokens([]), '')
  assert.equal(identifierFromTokens(['', ' ', '℃']), '')
})

test('重名依次加序号，已有值原样保留', () => {
  assert.equal(uniqueIdentifier('wenDu', []), 'wenDu')
  assert.equal(uniqueIdentifier('wenDu', ['wenDu']), 'wenDu2')
  assert.equal(uniqueIdentifier('wenDu', ['wenDu', 'wenDu2']), 'wenDu3')
  assert.equal(uniqueIdentifier('wenDu', new Set(['other'])), 'wenDu')
  assert.equal(uniqueIdentifier('', ['x']), '')
})

test('超过上限按上限截断，且仍以字母或下划线开头', () => {
  const tokens = ['a'.repeat(60), 'b'.repeat(60), 'c'.repeat(60)]
  const long = identifierFromTokens(tokens)
  assert.equal(long.length, IDENTIFIER_MAX_LENGTH)
  assert.match(long, /^[A-Za-z_][A-Za-z0-9_.-]*$/)
  assert.equal(identifierFromTokens(tokens, 10), long.slice(0, 10))
})

test('基名顶到上限时，序号要留在结果里而不是被截掉', () => {
  const base = 'a'.repeat(IDENTIFIER_MAX_LENGTH)
  const deduped = uniqueIdentifier(base, [base])
  assert.equal(deduped.length, IDENTIFIER_MAX_LENGTH)
  assert.ok(deduped.endsWith('2'))
  assert.notEqual(deduped, base)
  const third = uniqueIdentifier(base, [base, deduped])
  assert.ok(third.endsWith('3'))
})
