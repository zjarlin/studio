import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSlots, pointKeysOfConnection, pointsFor, slotKey, slotPrefix, slotScope } from '../frontend/views/iot/assembly/access/instanceScope.mjs'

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

test('实例列表本体在前，组件按装配顺序', () => {
  const slots = buildSlots({ connectionId: 'core-c', components })
  assert.deepEqual(slots.map((item) => item.slot), ['core', 'meter.instance1', 'meter.instance2', 'light.instance1'])
  assert.equal(slots[0].title, '本体')
  assert.equal(slots[0].connectionId, 'core-c')
  assert.equal(slots[1].connectionId, 'c1')
  assert.equal(slots[2].connectionId, null)
  assert.equal(slots[1].core, false)
})

test('没有装配时也保留本体行', () => {
  const slots = buildSlots({})
  assert.equal(slots.length, 1)
  assert.equal(slots[0].slot, 'core')
  assert.equal(slots[0].protocol, null)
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
