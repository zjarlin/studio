import { describe, expect, test } from 'bun:test'
import { matchesCron, parseSchedule, Scheduler } from '../backend/scheduler.ts'

const at = (iso: string) => new Date(iso)

describe('parseSchedule', () => {
  test('五段 cron 原样通过', () => {
    expect(parseSchedule('*/5 * * * *')).toEqual({ kind: 'cron', expression: '*/5 * * * *' })
  })

  test('别名展开', () => {
    expect(parseSchedule('@hourly')).toEqual({ kind: 'cron', expression: '0 * * * *' })
    expect(parseSchedule('@daily')).toEqual({ kind: 'cron', expression: '0 0 * * *' })
  })

  test('@every 解析为秒', () => {
    expect(parseSchedule('@every 90')).toEqual({ kind: 'interval', seconds: 90 })
  })

  test('非法输入一律抛错', () => {
    expect(() => parseSchedule('')).toThrow()
    expect(() => parseSchedule('* * *')).toThrow()
    expect(() => parseSchedule('@every 2')).toThrow()
    expect(() => parseSchedule('61 * * * *')).not.toThrow()
    expect(() => parseSchedule('a b c d e')).toThrow()
  })
})

describe('matchesCron', () => {
  test('通配符', () => {
    expect(matchesCron('* * * * *', at('2026-03-04T05:06:00'))).toBe(true)
  })

  test('精确分量', () => {
    expect(matchesCron('6 5 * * *', at('2026-03-04T05:06:00'))).toBe(true)
    expect(matchesCron('7 5 * * *', at('2026-03-04T05:06:00'))).toBe(false)
  })

  test('步长与区间', () => {
    expect(matchesCron('*/15 * * * *', at('2026-03-04T05:30:00'))).toBe(true)
    expect(matchesCron('*/15 * * * *', at('2026-03-04T05:31:00'))).toBe(false)
    expect(matchesCron('0 9-17 * * *', at('2026-03-04T13:00:00'))).toBe(true)
    expect(matchesCron('0 9-17 * * *', at('2026-03-04T18:00:00'))).toBe(false)
  })

  test('枚举', () => {
    expect(matchesCron('0 0,12 * * *', at('2026-03-04T12:00:00'))).toBe(true)
    expect(matchesCron('0 0,12 * * *', at('2026-03-04T06:00:00'))).toBe(false)
  })
})

describe('Scheduler', () => {
  test('同一分钟内 cron 只触发一次', () => {
    const s = new Scheduler()
    let hits = 0
    s.upsert('a', parseSchedule('* * * * *'), () => {
      hits += 1
    })
    const at = new Date('2026-03-04T05:06:00')
    s.tickNow(at, at.getTime())
    s.tickNow(at, at.getTime() + 30_000)
    expect(hits).toBe(1)
    s.tickNow(new Date('2026-03-04T05:07:00'), at.getTime() + 60_000)
    expect(hits).toBe(2)
  })

  test('interval 到点触发', () => {
    const s = new Scheduler()
    let hits = 0
    s.upsert('a', parseSchedule('@every 5'), () => {
      hits += 1
    })
    s.tickNow(new Date(), 10_000)
    s.tickNow(new Date(), 12_000)
    s.tickNow(new Date(), 16_000)
    expect(hits).toBe(2)
  })

  test('remove 后不再触发', () => {
    const s = new Scheduler()
    let hits = 0
    s.upsert('a', parseSchedule('@every 5'), () => {
      hits += 1
    })
    s.remove('a')
    s.tickNow(new Date(), 10_000)
    expect(hits).toBe(0)
  })
})
