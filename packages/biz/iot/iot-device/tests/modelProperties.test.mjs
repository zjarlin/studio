// 「组件有几个属性」现在必须从物模型文档数。
//
// 组件只定义物模型、不携带寄存器模板（`protocol.properties` 恒为空），
// 用协议数组计数会让每个组件都显示 0。
import assert from 'node:assert/strict'
import test from 'node:test'

import { propertyCountOf } from '../frontend/views/iot/assembly/shared/modelProperties.ts'

const models = [
  {
    id: 'm1',
    key: 'meter',
    version: 1,
    title: '电表',
    document: JSON.stringify({ title: '电表', properties: { power: {}, energy: {} } })
  },
  {
    id: 'm2',
    key: 'broken',
    version: 1,
    title: '坏文档',
    document: 'not json'
  }
]

test('按物模型文档的 properties 段计数', () => {
  assert.equal(propertyCountOf(models, 'm1'), 2)
})

test('文档缺失、结构不合法或解析失败时返回 0', () => {
  assert.equal(propertyCountOf(models, 'missing'), 0)
  assert.equal(propertyCountOf(models, null), 0)
  assert.equal(propertyCountOf(models, 'm2'), 0)
  assert.equal(propertyCountOf([
    { id: 'm3', key: 'array', version: 1, title: '数组', document: '[]' }
  ], 'm3'), 0)
})
