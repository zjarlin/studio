// 全局图元标识派生契约。钉住四件事（与复合图元同一个前缀、同一条规则）：
//   1. `custom_` 前缀是**服务端**的要求（内置图元只读），不是显示习惯；
//   2. 中文名 → 拼音 camelCase，与产品/设备/物模型/复合图元同一套规则；
//   3. 上限是后端 `SYMBOL_CODE` 的 80 位减前缀，不是物模型的 128；
//   4. 转写不出字母数字时只返回前缀，由调用方报「请填写名称」。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  SYMBOL_BODY_MAX,
  SYMBOL_PREFIX,
  isSymbolCode,
  symbolCodeFromName
} from '../frontend/graphics/symbol-editor/symbol-code.mjs'

test('中文名称派生成 custom_ + camelCase 拼音', () => {
  assert.equal(symbolCodeFromName('三相电表', []), 'custom_sanXiangDianBiao')
  assert.equal(symbolCodeFromName('泵组', []), 'custom_bengZu')
})

test('英文名称原样转 camelCase', () => {
  assert.equal(symbolCodeFromName('power meter', []), 'custom_powerMeter')
})

test('重名依次加序号，且序号落在前缀之后', () => {
  const taken = ['custom_bengZu']
  assert.equal(symbolCodeFromName('泵组', taken), 'custom_bengZu2')
  assert.equal(symbolCodeFromName('泵组', [...taken, 'custom_bengZu2']), 'custom_bengZu3')
})

test('内置图元的 code 不参与去重（形状不同，拿它们比只会无谓加序号）', () => {
  assert.equal(symbolCodeFromName('泵组', ['centrifugal-pump', 'elbow-45']), 'custom_bengZu')
})

test('长度上限是 80 位总长（前缀 7 位 + 73 位）而不是物模型的 128', () => {
  // 后端 `SYMBOL_CODE = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/`：总长 80。
  assert.equal(SYMBOL_PREFIX.length + SYMBOL_BODY_MAX, 80)
  const code = symbolCodeFromName('水'.repeat(80), [])
  assert.ok(code.length <= 80, `派生结果 ${code.length} 位超过后端上限：${code}`)
  assert.ok(/^custom_[A-Za-z0-9]+$/.test(code), `派生结果不符合 SYMBOL_CODE：${code}`)
})

test('数字开头的名称仍以前缀开头（前缀本身是合法起点）', () => {
  assert.equal(symbolCodeFromName('1号泵', []), 'custom__1HaoBeng')
})

test('转写不出字母数字时只返回前缀，由调用方拦下保存', () => {
  assert.equal(symbolCodeFromName('', []), SYMBOL_PREFIX)
  assert.equal(symbolCodeFromName('※※※', []), SYMBOL_PREFIX)
  assert.equal(isSymbolCode(SYMBOL_PREFIX), false)
  assert.equal(isSymbolCode('custom_youXiao'), true)
})
