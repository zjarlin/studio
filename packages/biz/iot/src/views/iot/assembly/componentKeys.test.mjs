import assert from 'node:assert/strict'
import test from 'node:test'
import { nextInstanceKey } from './componentKeys.mjs'

test('实例键跳过已用序号，删除中间实例后复用最小空位', () => {
  assert.equal(nextInstanceKey('meter', []), 'instance1')
  assert.equal(nextInstanceKey('meter', ['meter.instance1']), 'instance2')
  assert.equal(
    nextInstanceKey('meter', ['meter.instance1', 'meter.instance2', 'meter.instance3']),
    'instance4'
  )
  assert.equal(nextInstanceKey('meter', ['meter.instance1', 'meter.instance3']), 'instance2')
})

test('其他组件键的实例不占用当前组件键的序号', () => {
  assert.equal(nextInstanceKey('meter', ['gateway.instance1', 'gateway.instance2']), 'instance1')
})

test('填数量时逐个分配最小空闲实例键，保留前 N 个实例', () => {
  const used = ['meter.instance1', 'meter.instance2']
  let allocated = used
  const added = []
  for (let index = 2; index < 4; index++) {
    const key = nextInstanceKey('meter', allocated)
    allocated = [...allocated, `meter.${key}`]
    added.push(key)
  }
  assert.deepEqual(added, ['instance3', 'instance4'])
  // 数量减到 2 时只保留前两个实例，等于原有点位前缀不变。
  assert.deepEqual(allocated.slice(0, 2), ['meter.instance1', 'meter.instance2'])
})

