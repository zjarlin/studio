import { describe, expect, test } from 'bun:test'
import { formatDateTime, timeValue } from '../frontend/standalone/format.ts'

describe('formatDateTime', () => {
  test('ISO、毫秒、Date 与不可解析文本', () => {
    expect(formatDateTime('2026-12-07T01:02:03.000Z')).toMatch(/^2026-12-07 \d{2}:02:03$/)
    expect(formatDateTime(new Date('2026-12-07T01:02:03.000Z'))).toMatch(/^2026-12-07 \d{2}:02:03$/)
    expect(formatDateTime('not-a-time')).toBe('not-a-time')
    expect(formatDateTime(undefined)).toBe('-')
  })

  test('排序值对缺省与坏值稳定落到 0', () => {
    expect(timeValue(undefined)).toBe(0)
    expect(timeValue('bad')).toBe(0)
    expect(timeValue('2026-12-07T00:00:00.000Z')).toBeGreaterThan(0)
  })
})
