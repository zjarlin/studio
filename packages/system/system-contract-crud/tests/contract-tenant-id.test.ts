import { describe, expect, test } from 'bun:test'
import { canonicalTenantId } from '../backend/model/tenant-id.ts'

describe('契约租户号规范化', () => {
  test('前导零与负零归一成 bigint 规范十进制', () => {
    expect(canonicalTenantId('02002')).toBe('2002')
    expect(canonicalTenantId('0002002')).toBe('2002')
    expect(canonicalTenantId('-0')).toBe('0')
    expect(canonicalTenantId(null)).toBeNull()
  })

  test('非十进制与越界值显式拒绝', () => {
    expect(() => canonicalTenantId('20 02')).toThrow('租户编号必须是十进制整数')
    expect(() => canonicalTenantId('9223372036854775808')).toThrow('租户编号超出 bigint 范围')
    expect(() => canonicalTenantId('-9223372036854775809')).toThrow('租户编号超出 bigint 范围')
  })
})
