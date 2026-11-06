import assert from 'node:assert/strict'
import test from 'node:test'
import { componentKeyFromModel, nextInstanceKey } from './componentKeys.mjs'

test('组件键直接沿用合法模型键', () => {
  assert.equal(componentKeyFromModel('meter'), 'meter')
  assert.equal(componentKeyFromModel('aik1000-di24-gateway'), 'aik1000-di24-gateway')
})

test('模型键里的点和空白转下划线，避免破坏 组件键.实例键.属性键', () => {
  assert.equal(componentKeyFromModel('site.addzero.meter'), 'site_addzero_meter')
  assert.equal(componentKeyFromModel('三相 电表'), 'component')
  assert.equal(componentKeyFromModel('Meter Main'), 'Meter_Main')
})

test('数字开头的模型键补下划线，非法模型键回退到 component', () => {
  assert.equal(componentKeyFromModel('1000-gateway'), '_1000-gateway')
  assert.equal(componentKeyFromModel(''), 'component')
  assert.equal(componentKeyFromModel(undefined), 'component')
  assert.equal(componentKeyFromModel('---'), 'component')
})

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
