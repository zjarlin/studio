import { describe, expect, test } from 'bun:test'

import { silenceTimeText } from '../frontend/views/iot/alert/notify-policy/silence-time.ts'

/**
 * 静默窗口展示口径：后端交带 Z 的 ISO 绝对时刻（`toISOString()`），前端转本地可读时间。
 * 这些用例只断言"形状正确 + 不再露原始 ISO 串 + 绝对时刻不漂移"，不绑定具体时区小时数，
 * 以免 CI 时区不同导致脆弱断言。
 */
describe('静默窗口时间展示', () => {
  test('空值给空字符串', () => {
    expect(silenceTimeText('')).toBe('')
    expect(silenceTimeText(null)).toBe('')
    expect(silenceTimeText(undefined)).toBe('')
  })

  test('带 Z 的 ISO 串转成可读墙钟，不再露出 T / Z / 毫秒', () => {
    const shown = silenceTimeText('2026-11-19T00:00:00.000Z')
    expect(shown).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(shown).not.toContain('T')
    expect(shown).not.toContain('Z')
    expect(shown).not.toContain('.')
  })

  test('带偏移的 ISO 与等价 Z 串显示成同一本地时刻（绝对时刻不漂移）', () => {
    // 2026-11-19T08:00:00+08:00 与 2026-11-19T00:00:00.000Z 是同一绝对时刻。
    expect(silenceTimeText('2026-11-19T08:00:00+08:00'))
      .toBe(silenceTimeText('2026-11-19T00:00:00.000Z'))
  })

  test('结束时间同样走格式化（列表两列同口径）', () => {
    expect(silenceTimeText('2026-11-20T00:00:00.000Z'))
      .toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})
