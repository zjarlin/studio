import { describe, expect, test } from 'bun:test'
import { formatDateTime, timeValue } from '../frontend/standalone/format.ts'
import { DEFAULT_IOT_DATA_TEXTS, resolveIotDataTexts } from '../frontend/standalone/texts.ts'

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

describe('resolveIotDataTexts', () => {
  test('只覆盖部分键，其余保持默认；带参数的文案可替换', () => {
    const texts = resolveIotDataTexts({
      title: 'Telemetry',
      total: (total) => `Total ${total}`,
      pageSizeText: (size) => `${size} / page`
    })
    expect(texts.title).toBe('Telemetry')
    expect(texts.total(3)).toBe('Total 3')
    expect(texts.pageSizeText(20)).toBe('20 / page')
    // 未覆盖的键回落到默认，且默认对象没有被改写（多次调用互不影响）
    expect(texts.search).toBe(DEFAULT_IOT_DATA_TEXTS.search)
    expect(DEFAULT_IOT_DATA_TEXTS.title).toBe('设备遥测数据')
  })
})
