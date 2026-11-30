// 流程标识派生契约。流程 code 会被画面动作 `RUN_FLOW.flowKey` 按值引用，
// 落库后服务端拒改，所以「名称 → 标识」这条规则必须钉住：
//   1. 中文名 → 拼音 camelCase（与产品/设备/物模型同一套）；
//   2. 上限是后端 `PLAIN_CODE` 的 80 位，不是物模型的 128；
//   3. 重名依次加序号，不编 `flow_<timestamp>` 之类回退名。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FLOW_CODE_MAX_LENGTH, flowCodeFromName } from '../frontend/flow/flow-code.mjs'

test('中文名称派生成 camelCase 拼音', () => {
  assert.equal(flowCodeFromName('温度联锁', []), 'wenDuLianSuo')
  assert.equal(flowCodeFromName('启停流程', []), 'qiTingLiuCheng')
})

test('英文名称原样转 camelCase', () => {
  assert.equal(flowCodeFromName('start pump', []), 'startPump')
})

test('重名依次加序号', () => {
  assert.equal(flowCodeFromName('启停流程', ['qiTingLiuCheng']), 'qiTingLiuCheng2')
  assert.equal(flowCodeFromName('启停流程', ['qiTingLiuCheng', 'qiTingLiuCheng2']), 'qiTingLiuCheng3')
})

test('上限是 80 位而不是 128', () => {
  assert.equal(FLOW_CODE_MAX_LENGTH, 80)
  const code = flowCodeFromName('水'.repeat(80), [])
  assert.ok(code.length <= 80, `派生结果 ${code.length} 位超过后端上限：${code}`)
  assert.ok(/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(code), `派生结果不符合 PLAIN_CODE：${code}`)
})

test('数字开头补下划线，保持后端 PLAIN_CODE 的起点要求', () => {
  assert.equal(flowCodeFromName('1号流程', []), '_1HaoLiuCheng')
})

test('转写不出字母数字时返回空串，由调用方报「请填写名称」', () => {
  assert.equal(flowCodeFromName('', []), '')
  assert.equal(flowCodeFromName('※※※', []), '')
})
