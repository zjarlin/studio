import { describe, expect, test } from 'bun:test'
import {
  ConditionEventLatchImpl,
  conditionMatches,
  decimalComparison,
  isFiniteDecimalValue,
} from '../runtime/condition-events.ts'
import {
  EVENT_CONDITION_OPERATORS,
  isEventConditionOperator,
  isOrderedEventConditionOperator,
} from '../../shared/event-binding.ts'

describe('条件事件边沿状态', () => {
  test('首次满足只建立基准，不触发事件', () => {
    const latch = new ConditionEventLatchImpl()
    expect(latch.observe(true)).toBe(false)
    expect(latch.observe(true)).toBe(false)
  })

  test('从不满足变为满足时触发一次，连续满足不重复触发', () => {
    const latch = new ConditionEventLatchImpl()
    expect(latch.observe(false)).toBe(false)
    expect(latch.observe(true)).toBe(true)
    expect(latch.observe(true)).toBe(false)
  })

  test('再次落到不满足后再上升会重新触发', () => {
    const latch = new ConditionEventLatchImpl()
    latch.observe(false)
    expect(latch.observe(true)).toBe(true)
    expect(latch.observe(false)).toBe(false)
    expect(latch.observe(true)).toBe(true)
  })

  test('质量失败把基准重置为未知，恢复后的首个满足不触发', () => {
    const latch = new ConditionEventLatchImpl()
    latch.observe(false)
    expect(latch.observe(true)).toBe(true)
    expect(latch.observe(null)).toBe(false)
    expect(latch.observe(true)).toBe(false)
    expect(latch.observe(false)).toBe(false)
    expect(latch.observe(true)).toBe(true)
  })
})

describe('事件条件比较', () => {
  test('19 位整数按十进制精确比较', () => {
    expect(conditionMatches(
      { propertyKey: 'counter', operator: 'GREATER', value: '9007199254740993' },
      '9007199254740994',
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'counter', operator: 'LESS', value: '9007199254740993' },
      9007199254740994,
    )).toBe(false)
    expect(conditionMatches(
      { propertyKey: 'counter', operator: 'EQUAL', value: '9007199254740993' },
      9007199254740992,
    )).toBe(false)
  })

  test('字符串与数字不做数值相等比较，字符串之间按原文比较', () => {
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'EQUAL', value: 0.1 },
      '0.1',
    )).toBe(false)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'EQUAL', value: '1000' },
      '1e3',
    )).toBe(false)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'EQUAL', value: '2' },
      2,
    )).toBe(false)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'NOT_EQUAL', value: '2' },
      2,
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'EQUAL', value: 'RUN' },
      'RUN',
    )).toBe(true)
  })

  test('数字与 JSON 数字标记按精确数值比较，科学计数法只参与大小比较', () => {
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'EQUAL', value: 10 },
      (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON('10.0'),
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'LESS', value: '1.5e-3' },
      '0.00149',
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'ratio', operator: 'GREATER', value: '0.0001' },
      '0.00009999999999999999',
    )).toBe(false)
  })

  test('六个比较操作符', () => {
    const cases: readonly (readonly [string, unknown, unknown, boolean])[] = [
      ['EQUAL', 10, 10, true],
      ['NOT_EQUAL', 10, 10, false],
      ['GREATER', '10.01', 10, true],
      ['GREATER_EQUAL', 10, '10.0', true],
      ['LESS', 9.99, '10', true],
      ['LESS_EQUAL', 10, 10, true],
    ]
    for (const [operator, actual, expected, result] of cases) {
      expect(conditionMatches({ propertyKey: 'p', operator, value: expected }, actual)).toBe(result)
    }
  })

  test('非数值的相等比较按结构精确判断', () => {
    expect(conditionMatches(
      { propertyKey: 'state', operator: 'EQUAL', value: { code: 'RUN', level: [1, 2] } },
      { code: 'RUN', level: [1, 2] },
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'state', operator: 'NOT_EQUAL', value: { code: 'RUN' } },
      { code: 'STOP' },
    )).toBe(true)
  })

  test('大小比较遇到非数值明确抛错', () => {
    expect(() => conditionMatches(
      { propertyKey: 'text', operator: 'GREATER', value: 1 },
      'RUN',
    )).toThrow('大小比较条件仅适用于有限数值')
    expect(() => conditionMatches(
      { propertyKey: 'text', operator: 'LESS', value: Number.NaN },
      1,
    )).toThrow('大小比较条件仅适用于有限数值')
    expect(() => conditionMatches(
      { propertyKey: 'text', operator: 'GREATER', value: '1e' },
      1,
    )).toThrow('大小比较条件仅适用于有限数值')
  })

  test('共享操作符集合与运行期比较分支一致', () => {
    for (const operator of EVENT_CONDITION_OPERATORS) {
      expect(typeof conditionMatches({ propertyKey: 'p', operator, value: 1 }, 1)).toBe('boolean')
    }
    expect(isEventConditionOperator('GREATER')).toBe(true)
    expect(isEventConditionOperator('>')).toBe(false)
    expect(isOrderedEventConditionOperator('GREATER')).toBe(true)
    expect(isOrderedEventConditionOperator('EQUAL')).toBe(false)
    expect(isFiniteDecimalValue('9007199254740993')).toBe(true)
    expect(isFiniteDecimalValue(Number.NaN)).toBe(false)
  })

  test('比较函数不把大整数转成 Number', () => {
    expect(decimalComparison('123456789012345678901234567890', '123456789012345678901234567891')).toBe(-1)
    expect(decimalComparison('-0', '0')).toBe(0)
    expect(decimalComparison('1.20', '1.2')).toBe(0)
  })
})
