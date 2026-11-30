// date-kit 的行为契约：迁移等价（14 份 nowText / 4 份 dateTimeText 的既有语义），
// 外加把「本地墙钟」这件事说清楚，让每一条判据都能独立复现。
// 用 node:test 而不是 bun:test：本包被浏览器与 Node 两侧直接 import，宿主的 `bun run test`
// 用 node 跑，断言必须能在同一个运行时下复现。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  dateText,
  dateTimeText,
  dateTimeTextOfDate,
  epochMillisOf,
  isAfter,
  isBefore,
  calendarDateOf,
  nowText,
  plusMinutes,
  plusSeconds,
  textOfEpochMillis,
  timeText
} from '../shared/index.ts'

const wall = '2026-11-24 10:00:00'

test('nowText：本地墙钟、定宽 19 位、与 Date 的本地 getter 同源', () => {
  const text = nowText()
  assert.match(text, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  // 与「同一时刻用本地 getter 手拼」逐字相同（不能用 toISOString 比：那是 UTC）。
  const expected = dateTimeTextOfDate(new Date(Date.now()))
  assert.ok(expected === text || Math.abs(epochMillisOf(expected) - epochMillisOf(text)) <= 1000)
})

test('nowText：不出现毫秒、不出现 T 分隔符（Kotlin LocalDateTime + Jackson 的口径）', () => {
  const text = nowText()
  assert.equal(text.includes('.'), false, '毫秒会让平台侧按另一套格式解析')
  assert.equal(text.includes('T'), false, 'ISO 的 T 分隔符在 PostgreSQL 隐式转换里会带上时区语义')
})

test('dateTimeTextOfDate：本地 getter，不是 UTC；东八区不会整体偏 8 小时', () => {
  // 构造器形式是**本地**时间，所以格式化回来必须逐字相等 —— 与机器时区无关。
  const local = new Date(2026, 10, 24, 10, 0, 0)
  assert.equal(dateTimeTextOfDate(local), wall)
})

test('dateTimeTextOfDate：无效 Date 回 null（读侧不因一条坏行 500）', () => {
  assert.equal(dateTimeTextOfDate(new Date(Number.NaN)), null)
})

test('dateTimeText：TEXT 原样截到秒、Date 走本地 getter、null/undefined 回 null', () => {
  assert.equal(dateTimeText('2026-11-24 10:00:00'), wall)
  assert.equal(dateTimeText('2026-11-24 10:00:00.123'), wall, 'sql.js 的 TEXT 可能带毫秒')
  assert.equal(dateTimeText('2026-11-24T10:00:00.500Z'), wall, 'T 分隔符也要认（历史数据里有）')
  assert.equal(dateTimeText(new Date(2026, 10, 24, 10, 0, 0)), wall)
  assert.equal(dateTimeText(null), null)
  assert.equal(dateTimeText(undefined), null)
  assert.equal(dateTimeText(new Date(Number.NaN)), null)
})

test('dateTimeText：形状不认识时原样返回，不静默改写成 null', () => {
  // 「库里有值但格式奇怪」要能被上层看见；写成 null 会让这一列凭空消失。
  assert.equal(dateTimeText('not-a-timestamp'), 'not-a-timestamp')
})

test('dateText：date 列的 yyyy-MM-dd，本地 getter（东八区不会退一天）', () => {
  assert.equal(dateText(new Date(2026, 0, 2)), '2026-01-02')
  assert.equal(dateText('2026-01-02T00:00:00.000Z'), '2026-01-02')
  assert.equal(dateText(null), null)
  assert.equal(dateText(new Date(Number.NaN)), null)
})

test('epochMillisOf / textOfEpochMillis：本地时区往返，且忽略秒以下小数', () => {
  const millis = epochMillisOf(wall)
  assert.equal(new Date(millis).getFullYear(), 2026)
  assert.equal(new Date(millis).getMonth(), 10)
  assert.equal(new Date(millis).getDate(), 24)
  assert.equal(new Date(millis).getHours(), 10)
  assert.equal(textOfEpochMillis(millis), wall)
  // 微秒被忽略：同一秒内的两条记录判据只会更宽松最多 1 秒。
  assert.equal(epochMillisOf('2026-11-24 10:00:00.9'), millis)
})

test('epochMillisOf：非墙钟文本回 NaN（不用 Date.parse 的引擎相关行为）', () => {
  assert.ok(Number.isNaN(epochMillisOf('2026-11-24')))
  assert.ok(Number.isNaN(epochMillisOf('')))
})

test('plusSeconds / plusMinutes 跨分钟、跨小时', () => {
  assert.equal(plusSeconds(wall, 30), '2026-11-24 10:00:30')
  assert.equal(plusSeconds('2026-11-24 10:00:45', 30), '2026-11-24 10:01:15')
  assert.equal(plusMinutes(wall, 5), '2026-11-24 10:05:00')
  assert.equal(plusMinutes('2026-11-24 23:58:00', 5), '2026-11-25 00:03:00')
})

test('isBefore / isAfter：与 LocalDateTime.isBefore / isAfter 同义', () => {
  assert.equal(isBefore('2026-11-24 09:59:59', wall), true)
  assert.equal(isBefore(wall, wall), false)
  assert.equal(isAfter('2026-11-24 10:00:01', wall), true)
  assert.equal(isAfter(wall, wall), false)
})

test('calendarDateOf：只取日历日，用来判同一天', () => {
  assert.equal(calendarDateOf(wall), '2026-11-24')
  assert.equal(calendarDateOf('2026-11-24 23:59:59'), calendarDateOf('2026-11-24 00:00:00'))
})

test('timeText：time 列只取时分秒（PostgreSQL 给的是 1970-01-01 那天的 Date）', () => {
  // pg 对 `time without time zone` 会补一个占位日期；取年日会得到 1970-01-01。
  assert.equal(timeText(new Date(1970, 0, 1, 13, 45, 6)), '13:45:06')
  assert.equal(timeText('13:45:06'), '13:45:06')
  assert.equal(timeText('13:45:06.123456'), '13:45:06', 'sql.js 的 TEXT 可能带毫秒')
  assert.equal(timeText(null), null)
  assert.equal(timeText(undefined), null)
  assert.equal(timeText(new Date(Number.NaN)), null)
  assert.equal(timeText('不认识的形状'), '不认识的形状')
})
