/**
 * 规则求值器的十进制词法：只做解析、比较与告警文本投影。
 *
 * 单独测这一层，避免极值只经由 `evaluateCondition()` 间接覆盖；数字比较一旦
 * 回退到 `Number()`，这里会先失败，指向具体是解析、符号还是指数处理。
 */
import { describe, expect, test } from 'bun:test'
import { compareDecimal, decimalTextOf, parseDecimal } from '../backend/service/rule-number.ts'

function compare(left: string, right: string): number {
  const a = parseDecimal(left)
  const b = parseDecimal(right)
  if (a === null || b === null) throw new Error(`不可比较：${left} / ${right}`)
  return compareDecimal(a, b)
}

describe('十进制字面量解析', () => {
  test('接受定点、指数、正号、前导零与边界小数', () => {
    for (const text of ['0', '-0', '+0', '002', '.5', '5.', '1e3', '-1.5E-4', ' 001.20 ']) {
      expect(parseDecimal(text)).not.toBeNull()
    }
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('ONLINE')).toBeNull()
    expect(parseDecimal('12px')).toBeNull()
    expect(parseDecimal('0x10')).toBeNull()
    expect(parseDecimal('Infinity')).toBeNull()
    expect(parseDecimal(Number.NaN)).toBeNull()
  })

  test('零的符号统一，前导零与尾随零不改变数值', () => {
    expect(parseDecimal('-0.000')).toEqual({ sign: 0, digits: '', exponent: 0n })
    expect(compare('-0', '0')).toBe(0)
    expect(compare('0.3000', '0.3')).toBe(0)
    expect(compare('002', '2')).toBe(0)
    expect(compare('1e3', '1000.000')).toBe(0)
  })
})

describe('精确比较', () => {
  test('相邻 19 位整数不再被双精度折叠', () => {
    expect(compare('9007199254740993', '9007199254740992')).toBe(1)
    expect(compare('-9007199254740993', '-9007199254740992')).toBe(-1)
    expect(compare('9223372036854775807', '9223372036854775806')).toBe(1)
  })

  test('数量级不同先比指数，再逐位比较有效数字', () => {
    expect(compare('1e21', '9e20')).toBe(1)
    expect(compare('1e-21', '1e-22')).toBe(1)
    expect(compare('1.0', '0.999999999999999999')).toBe(1)
    expect(compare('123456789012345678901234567890', '123456789012345678901234567889')).toBe(1)
  })

  test('符号相反时负数更小；同符号负数反向比较', () => {
    expect(compare('-1', '1')).toBe(-1)
    expect(compare('-2', '-1')).toBe(-1)
    expect(compare('-0.5', '-0.50')).toBe(0)
  })

  test('指数差很小但有效数字相同的长串仍可比较', () => {
    // 1.000…001 vs 1.000…000，只差最后一位。
    expect(compare('1.0000000000000000000000001', '1.0000000000000000000000000')).toBe(1)
    expect(compare('10000000000000000000000001', '1.0000000000000000000000000e25')).toBe(1)
  })
})

describe('告警文本投影', () => {
  test('普通范围用定点，极端指数保留科学计数法', () => {
    expect(decimalTextOf('001.20')).toBe('1.2')
    expect(decimalTextOf('1e3')).toBe('1000')
    expect(decimalTextOf('1e-6')).toBe('0.000001')
    expect(decimalTextOf('123456789012345678901234567890')).toBe('123456789012345678901234567890')
    // 与 runtime-crud 的 `canonicalDecimal()` 同一条平铺边界：两侧各允许 19 个补零。
    expect(decimalTextOf('1e19')).toBe('10000000000000000000')
    expect(decimalTextOf('1e20')).toBe('1e+20')
    expect(decimalTextOf('1e-20')).toBe('0.00000000000000000001')
    expect(decimalTextOf('1e-21')).toBe('1e-21')
  })

  test('负值、零与非数值的投影', () => {
    expect(decimalTextOf('-0.0')).toBe('0')
    expect(decimalTextOf('-123.4500')).toBe('-123.45')
    expect(decimalTextOf('ONLINE')).toBeNull()
  })
})
