import { describe, expect, test } from 'bun:test'

import { canonicalDecimal, canonicalLong } from '../backend/index.ts'

describe('精确小数规范化', () => {
  test('不经过 number 即可保留超长整数与小数部分', () => {
    expect(canonicalDecimal('12345678901234567890.12345678901234567890'))
      .toBe('12345678901234567890.1234567890123456789')
  })

  test('统一正负号、前导零、尾随零与小数点写法', () => {
    expect(canonicalDecimal('+0001.2300')).toBe('1.23')
    expect(canonicalDecimal('.001200')).toBe('0.0012')
    expect(canonicalDecimal('-000.000')).toBe('0')
    expect(canonicalDecimal('1.')).toBe('1')
  })

  test('指数按十进制位移，并在极端范围保留科学计数法', () => {
    expect(canonicalDecimal('1.20e3')).toBe('1200')
    expect(canonicalDecimal('12.30e-2')).toBe('0.123')
    expect(canonicalDecimal('1e30')).toBe('1e+30')
    expect(canonicalDecimal('1e-30')).toBe('1e-30')
    expect(canonicalDecimal('12.30e30')).toBe('1.23e+31')
    expect(canonicalDecimal('-12.30e-30')).toBe('-1.23e-29')
  })

  test('拒绝非有限 JavaScript 数值与非法十进制文本', () => {
    expect(canonicalDecimal(Number.NaN)).toBeNull()
    expect(canonicalDecimal(Number.POSITIVE_INFINITY)).toBeNull()
    expect(canonicalDecimal('')).toBeNull()
    expect(canonicalDecimal('.')).toBeNull()
    expect(canonicalDecimal('1,2')).toBeNull()
    expect(canonicalDecimal('1e')).toBeNull()
    expect(canonicalDecimal(1n)).toBeNull()
  })
})

describe('64 位整数规范化', () => {
  test('精确接受 min/max，并规范化符号与前导零', () => {
    expect(canonicalLong('9223372036854775807')).toBe('9223372036854775807')
    expect(canonicalLong('-9223372036854775808')).toBe('-9223372036854775808')
    expect(canonicalLong('+0009223372036854775806')).toBe('9223372036854775806')
    expect(canonicalLong('-000000')).toBe('0')
  })

  test('拒绝越界值和已经失去精度的 JavaScript 数字', () => {
    expect(canonicalLong('9223372036854775808')).toBeNull()
    expect(canonicalLong('-9223372036854775809')).toBeNull()
    expect(canonicalLong(Number.MAX_SAFE_INTEGER + 1)).toBeNull()
    expect(canonicalLong('1.0')).toBeNull()
    expect(canonicalLong('')).toBeNull()
    expect(canonicalLong(true)).toBeNull()
  })
})
