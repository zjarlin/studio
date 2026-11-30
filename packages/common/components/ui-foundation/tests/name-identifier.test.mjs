// 名称 → 标识的拼音切词契约。钉住三件事：
//   1. 中文按字切音节再拼 camelCase（不整词猜「词边界」）；
//   2. 中英混写的数字/缩写不会产出 `dN100` 这类读不出的形状；
//   3. 无法切出字母数字时返回空串，由调用方决定文案 —— 不静默编一个 `untitled`。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { identifierFromName, pinyinTokens, uniqueIdentifierFromName } from '../frontend/value/name-identifier.ts'

test('中文名称逐字切音节', () => {
  assert.deepEqual(pinyinTokens('设备模型'), ['she', 'bei', 'mo', 'xing'])
  assert.deepEqual(pinyinTokens('三相电表'), ['san', 'xiang', 'dian', 'biao'])
})

test('中文名称拼成 camelCase 标识', () => {
  assert.equal(identifierFromName('设备模型'), 'sheBeiMoXing')
  assert.equal(identifierFromName('温度'), 'wenDu')
  assert.equal(identifierFromName('三相电表'), 'sanXiangDianBiao')
})

test('英文名称保持单词形状并转 camelCase', () => {
  assert.equal(identifierFromName('power meter'), 'powerMeter')
  assert.equal(identifierFromName('Power Meter'), 'powerMeter')
  assert.equal(identifierFromName('temperature'), 'temperature')
})

test('中英混写：数字与缩写不产出 dN100，数字开头补下划线', () => {
  assert.equal(identifierFromName('DN100 水表'), 'dn100ShuiBiao')
  assert.equal(identifierFromName('1号泵'), '_1HaoBeng')
})

test('空白与无可切字符返回空串', () => {
  assert.equal(identifierFromName(''), '')
  assert.equal(identifierFromName('   '), '')
  assert.deepEqual(pinyinTokens(undefined), [])
})

test('同名属性依次加序号', () => {
  assert.equal(uniqueIdentifierFromName('温度', []), 'wenDu')
  assert.equal(uniqueIdentifierFromName('温度', ['wenDu']), 'wenDu2')
  assert.equal(uniqueIdentifierFromName('温度', ['wenDu', 'wenDu2']), 'wenDu3')
})
