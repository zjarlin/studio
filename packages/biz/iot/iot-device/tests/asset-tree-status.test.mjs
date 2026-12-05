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
  lastOnlineText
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

test('最后上线按时间距离给相对时间', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0, 0)
  assert.equal(lastOnlineText(new Date(now - 3_000).toISOString(), now), '刚刚')
  assert.equal(lastOnlineText(new Date(now - 35_000).toISOString(), now), '35 秒前')
  assert.equal(lastOnlineText(new Date(now - 18 * 60_000).toISOString(), now), '18 分钟前')
  assert.equal(lastOnlineText(new Date(now - 5 * 3_600_000).toISOString(), now), '5 小时前')
  assert.equal(lastOnlineText(new Date(now - 2 * 86_400_000 - 3_600_000).toISOString(), now), '2 天前')
})

test('超过三天给日期（本地时区到分钟）', () => {
  const value = '2026-11-20 08:35:00'
  assert.equal(lastOnlineText(value, new Date('2026-12-05 12:00:00').getTime()), '2026-11-20 08:35')
})

test('空值与坏值不渲染，未来时间不编「0 秒前」', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0, 0)
  assert.equal(lastOnlineText(''), '')
  assert.equal(lastOnlineText(null), '')
  assert.equal(lastOnlineText('不是时间', now), '')
  // 设备时钟比服务端快：照日期显示，不补成「刚刚」。
  const pad = (value) => String(value).padStart(2, '0')
  const future = new Date(now + 60_000)
  assert.equal(
    lastOnlineText(future, now),
    `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())} ${pad(future.getHours())}:${pad(future.getMinutes())}`
  )
})
