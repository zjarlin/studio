import { describe, expect, test } from 'bun:test'
import { positiveDecimalIdText, stringIdsOf } from '../frontend/views/iot/alert/notify-identifiers.ts'

const HUGE_ID = '2080523674778288136'

describe('通知组与成员主键文本', () => {
  test('19 位字符串原样保留，提交 JSON 仍是字符串', () => {
    const ids = stringIdsOf([HUGE_ID, '17', 18])
    expect(ids).toEqual([HUGE_ID, '17', '18'])
    expect(JSON.stringify({ groupIds: ids })).toBe(`{"groupIds":["${HUGE_ID}","17","18"]}`)
  })

  test('非法与不安全数值不冒充主键', () => {
    expect(stringIdsOf([Number(HUGE_ID), 0, -1, 1.5, '', null, 'not-a-number'])).toEqual([])
    expect(positiveDecimalIdText(` ${HUGE_ID} `)).toBe(HUGE_ID)
    expect(positiveDecimalIdText(17)).toBe('17')
  })
})
