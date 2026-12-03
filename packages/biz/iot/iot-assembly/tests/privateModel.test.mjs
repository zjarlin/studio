// 「本体物模型 + 私有能力」合并语义的判据表。
//
// 这一份纯函数被四处共用（装配计划、有效物模型、协议模板点名、写入校验、
// 详情页 affordance 列表），所以每条规则只在这里钉一次：谁把它改出偏差，
// 这组用例先红，而不是等到浏览器里「私有属性没出现」或「保存后立刻变脏」。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  composeCoreSections,
  coreConflicts,
  emptySections,
  hasCapabilities,
  invalidIdentifiers,
  sectionsOf,
  serializeSections,
} from '../shared/private-model.ts'

const CORE = JSON.stringify({
  '@context': 'https://www.w3.org/2022/wot/td/v1.1',
  '@type': 'tm:ThingModel',
  title: '水箱',
  properties: { level: { type: 'number' }, 'tank.level2': { type: 'number' } },
  actions: { flush: { input: { type: 'null' } } },
  events: { overflow: { data: { type: 'string' } } },
})

test('sectionsOf：只认对象，坏 JSON / 标量 / 数组一律退化为空', () => {
  assert.deepEqual(sectionsOf(null), emptySections())
  assert.deepEqual(sectionsOf(undefined), emptySections())
  assert.deepEqual(sectionsOf(''), emptySections())
  assert.deepEqual(sectionsOf('   '), emptySections())
  assert.deepEqual(sectionsOf('null'), emptySections())
  assert.deepEqual(sectionsOf('{}'), emptySections())
  // 读侧宽容口径：一条坏行不该让整张装配页 500。
  assert.deepEqual(sectionsOf('{'), emptySections())
  assert.deepEqual(sectionsOf('[1,2]'), emptySections())
  assert.deepEqual(sectionsOf('42'), emptySections())
  // 段本身不是对象、schema 不是对象、空键：都按「没有这一项」处理。
  assert.deepEqual(
    sectionsOf(JSON.stringify({ properties: 'x', actions: { ok: 1 }, events: { '  ': {} } })),
    emptySections(),
  )
})

test('sectionsOf：原文里的 @context / title 不进三段', () => {
  const sections = sectionsOf(CORE)
  assert.deepEqual(Object.keys(sections.properties).sort(), ['level', 'tank.level2'])
  assert.deepEqual(Object.keys(sections.actions), ['flush'])
  assert.deepEqual(Object.keys(sections.events), ['overflow'])
})

test('serializeSections：固定段序、空段省略、全空给 null', () => {
  assert.equal(serializeSections(emptySections()), null)
  const text = serializeSections({
    properties: { b: { type: 'string' }, a: { type: 'number' } },
    actions: {},
    events: { e: { data: { type: 'string' } } },
  })
  assert.equal(text, '{"properties":{"b":{"type":"string"},"a":{"type":"number"}},"events":{"e":{"data":{"type":"string"}}}}')
})

test('serializeSections ∘ sectionsOf 是幂等的（保存后不该立刻显示未保存）', () => {
  // `useAssembly.dirty` 是 JSON 文本快照比较：写进去的字符串与读回来的必须逐字节相同。
  const once = serializeSections(sectionsOf(CORE))
  assert.equal(serializeSections(sectionsOf(once)), once)
  // 私有片段只有三段，不残留 @context / title。
  assert.equal(once.includes('@context'), false)
  assert.equal(once.includes('"title"'), false)
})

test('composeCoreSections：私有段在后，同名键由私有覆盖', () => {
  const core = JSON.stringify({ properties: { level: { type: 'number' } } })
  const priv = JSON.stringify({ properties: { level: { type: 'integer' }, flow: { type: 'number' } } })
  const merged = composeCoreSections(core, priv)
  assert.deepEqual(Object.keys(merged.properties).sort(), ['flow', 'level'])
  // 覆盖语义（调用方应先用 coreConflicts 拦，否则会静默只跑一份）。
  assert.deepEqual(merged.properties.level, { type: 'integer' })
  // 缺一边不炸：空文本、null、undefined 都当「没有」。
  assert.deepEqual(composeCoreSections(null, null), emptySections())
  assert.deepEqual(Object.keys(composeCoreSections(CORE, null).properties).sort(), ['level', 'tank.level2'])
})

test('coreConflicts：同段同名才算冲突，跨段同名合法', () => {
  const priv = JSON.stringify({
    properties: { level: { type: 'number' }, flow: { type: 'number' } },
    actions: { flush: {} },
    // 与本体属性同名的**事件**不冲突：WoT 里它们住在不同的对象，判据是 `段 + 键`。
    events: { level: {} },
  })
  assert.deepEqual(coreConflicts(CORE, priv), ['属性 level', '动作 flush'])
  assert.deepEqual(coreConflicts(CORE, null), [])
  assert.deepEqual(coreConflicts(null, priv), [])
})

test('invalidIdentifiers：形状不符合 WoT 标识约定的键', () => {
  assert.deepEqual(invalidIdentifiers(emptySections()), [])
  const bad = {
    properties: { ok: {}, '1bad': {}, 'has space': {} },
    actions: { 'a.b-c_d': {} },
    events: { '': {} },
  }
  // 空键在 `sectionsOf` 里就被丢掉了；这里直接构造三段，所以它会出现在结果里。
  assert.deepEqual(invalidIdentifiers(bad), ['属性 1bad', '属性 has space', '事件 '])
})

test('hasCapabilities：任一段有内容即为真', () => {
  assert.equal(hasCapabilities(emptySections()), false)
  assert.equal(hasCapabilities(sectionsOf('null')), false)
  assert.equal(hasCapabilities(sectionsOf(JSON.stringify({ events: { alarm: {} } }))), true)
})
