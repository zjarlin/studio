/**
 * 设备连接状态筛选的**请求形状**与选择状态。
 *
 * 这一组守的是「筛选到底有没有发出去、发的是不是那个键」：
 * 参数名写成 `status` 会被后端当成启用状态（而 page 根本不认它），
 * 空值不省略会变成 `= ''` 的精确匹配，两条都不会报错，只会让筛选项静默失效。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEVICE_CONNECTION_OPTIONS,
  deviceQuery,
  nextProductSelection
} from '../frontend/views/iot/assets/asset-tree.mjs'

test('未选产品时没有请求参数（右栏上下文缺失就不该打后端）', () => {
  assert.equal(deviceQuery({ productId: '', deviceStatus: 'ONLINE' }), null)
  assert.equal(deviceQuery({}), null)
})

test('连接状态进 `deviceStatus`，且不再产生启用状态 `status`', () => {
  const query = deviceQuery({ productId: 21, deviceStatus: 'ONLINE' })
  assert.deepEqual(query, { pageNo: 1, pageSize: 10, productId: '21', deviceStatus: 'ONLINE' })
  assert.equal(Object.hasOwn(query, 'status'), false)
})

test('空串 / null / undefined 都省略 `deviceStatus`（不能让后端按空串精确匹配）', () => {
  for (const deviceStatus of ['', null, undefined]) {
    const query = deviceQuery({ productId: '21', deviceStatus })
    assert.deepEqual(query, { pageNo: 1, pageSize: 10, productId: '21' })
    assert.equal(Object.hasOwn(query, 'deviceStatus'), false)
  }
})

test('连接状态与关键词、分类同时出现时各自保留', () => {
  const query = deviceQuery({
    productId: '21',
    categoryId: '11',
    keyword: ' 配电柜 ',
    deviceStatus: 'HEARTBEAT_LOST',
    pageNo: 2,
    pageSize: 50
  })
  assert.deepEqual(query, {
    pageNo: 2,
    pageSize: 50,
    productId: '21',
    deviceName: '配电柜',
    categoryId: '11',
    deviceStatus: 'HEARTBEAT_LOST'
  })
})

test('连接状态筛选项恰好是运行时写入的四个枚举名，顺序与标签固定', () => {
  assert.deepEqual(DEVICE_CONNECTION_OPTIONS, [
    { value: 'ONLINE', label: '在线' },
    { value: 'OFFLINE', label: '离线' },
    { value: 'HEARTBEAT_LOST', label: '心跳丢失' },
    { value: 'DATA_ABNORMAL', label: '数据异常' }
  ])
})

test('切换产品同时清空关键词、分类与连接状态', () => {
  const next = nextProductSelection(
    {
      productId: '21',
      deviceKeyword: '配电柜',
      deviceCategoryId: '11',
      deviceConnectionStatus: 'ONLINE'
    },
    '22'
  )
  assert.deepEqual(next, {
    productId: '22',
    deviceKeyword: '',
    deviceCategoryId: '',
    deviceConnectionStatus: ''
  })
})

test('重复点同一个产品返回原对象，不重置已设好的筛选', () => {
  const state = {
    productId: '21',
    deviceKeyword: '配电柜',
    deviceCategoryId: '11',
    deviceConnectionStatus: 'ONLINE'
  }
  assert.equal(nextProductSelection(state, '21'), state)
})
