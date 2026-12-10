import { describe, expect, test } from 'bun:test'
import { asUtcInstant, asUtcWallClock } from '../frontend/views/iot/alert/record/alarm-time.ts'

/**
 * 告警记录页的时间口径回归。
 *
 * 契约 CRUD 读的是 `timestamp without time zone`，会话钉 UTC 后交回的是 UTC 墙钟
 * 原文；`formatTime()` 直接 `new Date(裸墙钟)` 会按浏览器本地时区解释，东八区
 * 于是少 8 小时。查询方向相反：日期选择器给本地墙钟，得先折回 UTC 才能过滤。
 * 这里只验纯函数，不依赖浏览器与具体时区。
 */
describe('告警记录页时间换算', () => {
  test('UTC 墙钟补成绝对时刻，已带时区的不动', () => {
    expect(asUtcInstant('2026-12-09 08:50:51')).toBe('2026-12-09T08:50:51Z')
    expect(asUtcInstant('2026-12-09T08:50:51.123456')).toBe('2026-12-09T08:50:51.123456Z')
    expect(asUtcInstant('2026-12-09T08:50:51Z')).toBe('2026-12-09T08:50:51Z')
    expect(asUtcInstant('2026-12-09T16:50:51+08:00')).toBe('2026-12-09T16:50:51+08:00')
  })

  test('空值保持空串', () => {
    expect(asUtcInstant(null)).toBe('')
    expect(asUtcInstant(undefined)).toBe('')
    expect(asUtcInstant('  ')).toBe('')
    expect(asUtcWallClock(null)).toBe('')
  })

  test('查询上送的 UTC 墙钟与选择器输入的本地时刻是同一瞬间', () => {
    for (const local of ['2026-12-09 16:00:00', '2026-12-09 00:30:00', '2027-01-01 08:05:09']) {
      const utc = asUtcWallClock(local)
      expect(utc).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
      expect(new Date(`${utc.replace(' ', 'T')}Z`).getTime()).toBe(new Date(local.replace(' ', 'T')).getTime())
    }
  })
})
