// 设备「发布 WoT 模型」的标识派生契约。钉住三件事：
//   1. 标识**只**来自文档 title（中文转拼音 + camelCase），与属性键同一套规则；
//   2. 文档坏了 / 没有标题 / 标题转写不出字母数字时返回空串 —— 由调用方报错，不编 `untitled`；
//   3. 英文标题保持原形状（`power meter` → `powerMeter`），不整段小写。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { modelKeyOfDocument, modelTitleOfDocument } from '../frontend/workspace/model-key.mjs'

const doc = (value) => JSON.stringify(value)

test('标识取自文档标题的中文拼音', () => {
  assert.equal(modelKeyOfDocument(doc({ '@type': 'tm:ThingModel', title: '三相电表' })), 'sanXiangDianBiao')
  assert.equal(modelKeyOfDocument(doc({ title: '设备模型' })), 'sheBeiMoXing')
})

test('英文标题拼成 camelCase，缩写整词小写', () => {
  assert.equal(modelKeyOfDocument(doc({ title: 'power meter' })), 'powerMeter')
  assert.equal(modelKeyOfDocument(doc({ title: 'DN100 水表' })), 'dn100ShuiBiao')
})

test('文档坏了、不是对象、没有标题都返回空串', () => {
  assert.equal(modelKeyOfDocument('not json'), '')
  assert.equal(modelKeyOfDocument('[1,2]'), '')
  assert.equal(modelKeyOfDocument(doc({ properties: {} })), '')
  assert.equal(modelKeyOfDocument(doc({ title: '   ' })), '')
  assert.equal(modelKeyOfDocument(doc({ title: '—— / ——' })), '')
  assert.equal(modelKeyOfDocument(''), '')
})

test('标题原文按文档返回，供界面提示用', () => {
  assert.equal(modelTitleOfDocument(doc({ title: '水处理' })), '水处理')
  assert.equal(modelTitleOfDocument(doc({ title: 42 })), '')
  assert.equal(modelTitleOfDocument('not json'), '')
})
