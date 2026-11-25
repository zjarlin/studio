import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultSymbolLabel, repairSymbolLabel } from '../frontend/graphics/symbol-label.mjs'

const messages = { 'symbols.gear-pump': '齿轮泵' }
const translate = (key) => messages[key] ?? key
const hasKey = (key) => key in messages
const gearPump = { code: 'gear-pump', name: '齿轮泵' }
const custom = { code: 'custom_1', name: '蹬蹬骑车' }

test('系统图元优先用词条，项目图元用图元名称', () => {
  assert.equal(defaultSymbolLabel('gear-pump', gearPump, translate, hasKey), '齿轮泵')
  assert.equal(defaultSymbolLabel('custom_1', custom, translate, hasKey), '蹬蹬骑车')
})

test('词条与名称都取不到时退回标识，不拼出 symbols. 前缀', () => {
  assert.equal(defaultSymbolLabel('custom_9', undefined, translate, hasKey), 'custom_9')
  assert.equal(defaultSymbolLabel('custom_9', { code: 'custom_9' }, translate, hasKey), 'custom_9')
  // 没有 te 时按「取回的仍是 key」判断缺词条。
  assert.equal(defaultSymbolLabel('custom_1', custom, translate), '蹬蹬骑车')
})

test('历史图纸里写成 i18n key 的名称被修复，用户改过的名称保持原样', () => {
  assert.equal(repairSymbolLabel('symbols.custom_1', 'custom_1', custom, translate, hasKey), '蹬蹬骑车')
  assert.equal(repairSymbolLabel('', 'gear-pump', gearPump, translate, hasKey), '齿轮泵')
  assert.equal(repairSymbolLabel('1 号泵', 'custom_1', custom, translate, hasKey), '1 号泵')
})
