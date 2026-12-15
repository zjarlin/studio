/**
 * 设备列表的连接状态与最后上线。
 *
 * 评审里的 P1：页面只有一个读 `status` 的列，所有启用的设备看起来都一样绿，
 * 现场想找的「哪台掉线了」在这一页看不到。这一组守 `asset-tree.mjs` 的纯规则，
 * 判据来自 `iot-overview` 的 `deviceStatusCount` 与真库取值分布。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  deviceConnectionStatusTag,
  deviceStatusTag,
  formatDeviceTime
} from '../frontend/views/iot/assets/asset-tree.mjs'

test('四个连接状态按精确大小写给出文案', () => {
  assert.deepEqual(deviceConnectionStatusTag('ONLINE'), { text: '在线', type: 'success' })
  assert.deepEqual(deviceConnectionStatusTag('OFFLINE'), { text: '离线', type: 'info' })
  assert.deepEqual(deviceConnectionStatusTag('HEARTBEAT_LOST'), { text: '心跳丢失', type: 'warning' })
  assert.deepEqual(deviceConnectionStatusTag('DATA_ABNORMAL'), { text: '数据异常', type: 'danger' })
})

test('大小写不同的历史值不冒充在线', () => {
  // 真库里 `on` / `online` 与 `ONLINE` 并存；首页统计把它们算进「未知」。
  assert.deepEqual(deviceConnectionStatusTag('online'), { text: '未知', type: 'info' })
  assert.deepEqual(deviceConnectionStatusTag('on'), { text: '未知', type: 'info' })
})

test('缺失的连接状态不渲染空标签块', () => {
  assert.deepEqual(deviceConnectionStatusTag(null), { text: '', type: 'info' })
  assert.deepEqual(deviceConnectionStatusTag(undefined), { text: '', type: 'info' })
  assert.deepEqual(deviceConnectionStatusTag(''), { text: '', type: 'info' })
})

test('启用状态与连接状态是两件事', () => {
  assert.deepEqual(deviceStatusTag(1), { text: '启用', type: 'success' })
  assert.deepEqual(deviceStatusTag(0), { text: '停用', type: 'info' })
  // 启用但离线：两个标签同时成立。
  assert.equal(deviceStatusTag('1').text, '启用')
  assert.equal(deviceConnectionStatusTag('OFFLINE').text, '离线')
})

test('最后上线与「最近采样」同口径：绝对时间，不用相对时间', () => {
  // `2026-11-20 08:35:00` 是库里的无时区 UTC 墙钟文本；展示时必须先补 `Z`，
  // 否则 CST 机器会按本地时区读成早 8 小时。断言到 `toLocaleString()` 的同一份结果，
  // 不绑死 Node 的 LANG。
  const expected = new Date('2026-11-20T08:35:00Z').toLocaleString()
  assert.equal(formatDeviceTime('2026-11-20 08:35:00'), expected)
})

test('带时区的 ISO 按原偏移解析', () => {
  const value = '2026-12-09T11:49:11+08:00'
  assert.equal(formatDeviceTime(value), new Date(value).toLocaleString())
})

test('空值不渲染，坏值原样交回（不伪造时间）', () => {
  assert.equal(formatDeviceTime(''), '')
  assert.equal(formatDeviceTime(null), '')
  assert.equal(formatDeviceTime(undefined), '')
  assert.equal(formatDeviceTime('不是时间'), '不是时间')
})
