import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSlots, hasCoreSlot, pointKeysOfConnection, pointsFor, slotKey, slotPrefix, slotScope } from '../frontend/views/iot/assembly/access/instanceScope.mjs'

const components = [
  { key: 'meter', instanceKey: 'instance1', title: '电表 A', connectionId: 'c1' },
  { key: 'meter', instanceKey: 'instance2', title: '电表 B', connectionId: null },
  { key: 'light', instanceKey: 'instance1', title: '三色灯', connectionId: 'c2' }
]

test('组件实例槽位键与点位前缀一致', () => {
  assert.equal(slotKey(components[0]), 'meter.instance1')
  assert.equal(slotPrefix(components[0]), 'meter.instance1.')
})

test('本体只拥不带任何组件前缀的键', () => {
  const core = slotScope('', components)
  assert.equal(core('temperature'), true)
  assert.equal(core('meter.instance1.temperature'), false)
  assert.equal(core('light.instance1.color'), false)
  // 前缀相近但不是组件实例的键仍归本体。
  assert.equal(core('metering'), true)
})

test('组件实例只拥自己的前缀', () => {
  const first = slotScope('meter.instance1.', components)
  assert.equal(first('meter.instance1.temperature'), true)
  assert.equal(first('meter.instance2.temperature'), false)
  assert.equal(first('meter.temperature'), false)
})

test('存量装配：本体在前，组件按装配顺序', () => {
  // 还有本体连接时，本体是一个真实的接入对象，必须留在列表里。
  const slots = buildSlots({ connectionId: 'core-c', components })
  assert.deepEqual(slots.map((item) => item.slot), ['core', 'meter.instance1', 'meter.instance2', 'light.instance1'])
  assert.equal(slots[0].title, '本体')
  assert.equal(slots[0].connectionId, 'core-c')
  assert.equal(slots[1].connectionId, 'c1')
  assert.equal(slots[2].connectionId, null)
  assert.equal(slots[1].core, false)
})

test('本体协议存在时也是真实的接入对象', () => {
  const slots = buildSlots({ protocol: { driverId: 'modbus-rtu', protocolCode: 'MODBUS_RTU', properties: [] }, components })
  assert.equal(slots[0].slot, 'core')
})

test('迁移完成后只剩组件实例：不再渲染空的本体槽位', () => {
  // 新语义下能力只能来自组件：没有本体协议也没有本体连接时，
  // 本体槽位点进去什么都没有，渲染它等于给用户一个假选项。
  const slots = buildSlots({ components })
  assert.deepEqual(slots.map((item) => item.slot), ['meter.instance1', 'meter.instance2', 'light.instance1'])
  assert.equal(slots.some((item) => item.core), false)
})

test('空装配没有实例，也没有本体槽位', () => {
  assert.deepEqual(buildSlots({}), [])
  assert.deepEqual(buildSlots(null), [])
  assert.deepEqual(buildSlots(undefined), [])
})

test('本体槽位判据只看「有没有东西可绑」', () => {
  assert.equal(hasCoreSlot({}), false)
  assert.equal(hasCoreSlot(null), false)
  // 只有物模型不算：物模型本身不产生点位，没有协议与连接时绑不了任何东西。
  assert.equal(hasCoreSlot({ modelId: 'm1' }), false)
  assert.equal(hasCoreSlot({ protocol: { driverId: 'd', protocolCode: 'p', properties: [] } }), true)
  assert.equal(hasCoreSlot({ connectionId: 'c1' }), true)
  assert.equal(hasCoreSlot({ connectionId: null }), false)
})

test('点位按键前缀分组，互不串扰', () => {
  const points = [
    { key: 'temperature' },
    { key: 'meter.instance1.temperature' },
    { key: 'meter.instance2.temperature' },
    { key: 'light.instance1.color' }
  ]
  assert.deepEqual(pointsFor(points, '', components).map((p) => p.key), ['temperature'])
  assert.deepEqual(pointsFor(points, 'meter.instance1.', components).map((p) => p.key), ['meter.instance1.temperature'])
  assert.deepEqual(pointsFor(points, 'light.instance1.', components).map((p) => p.key), ['light.instance1.color'])
})

test('删除连接时能列出它名下的点位键', () => {
  const points = [
    { key: 'a', connectionId: 'c1' },
    { key: 'b', connectionId: 'c2' },
    { key: 'c' }
  ]
  assert.deepEqual(pointKeysOfConnection(points, 'c1'), ['a'])
  assert.deepEqual(pointKeysOfConnection(points, 'c9'), [])
})
