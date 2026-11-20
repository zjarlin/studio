import { describe, expect, test } from 'bun:test'
import { LegacyIdGenerator, legacyBodyId } from '../backend/legacy-ids.ts'

describe('LegacyIdGenerator', () => {
  test('生成的 id 落在 Number.MAX_SAFE_INTEGER 以内，且是十进制字符串', () => {
    // 这条不是「防御性断言」：Kotlin 的 41 位毫秒布局必然超过 2^53
    // （实测 JVM 产出 2123782952679591936），而 sql.js 绑定超安全整数的 number
    // 会静默丢精度，症状是「插入成功、按 id 查不到」。所以位布局必须换掉。
    const generator = new LegacyIdGenerator()
    const ids = Array.from({ length: 200 }, () => generator.next())
    for (const id of ids) {
      expect(typeof id).toBe('string')
      expect(/^\d+$/.test(id)).toBe(true)
      const asNumber = Number(id)
      expect(Number.isSafeInteger(asNumber)).toBe(true)
      // 精确往返：字符串 → number → 字符串必须还原，任何丢精度都会在这里现形。
      expect(String(asNumber)).toBe(id)
    }
  })

  test('单调递增，且不重复', () => {
    // `page` 在 `sort` 相同时按 `id ASC` 排；新行 id 比旧行小会让翻页顺序跳。
    const generator = new LegacyIdGenerator()
    const ids = Array.from({ length: 5000 }, () => generator.next())
    const unique = new Set(ids)
    expect(unique.size).toBe(ids.length)
    for (let index = 1; index < ids.length; index += 1) {
      expect(BigInt(ids[index] as string) > BigInt(ids[index - 1] as string)).toBe(true)
    }
  })

  test('同一毫秒内的连续调用不撞号（序列号在同一秒内自增）', () => {
    // 200 次 `next()` 大多落在同一秒里；如果序列号没起作用，这里全是同一个值。
    const generator = new LegacyIdGenerator()
    const ids = new Set(Array.from({ length: 200 }, () => generator.next()))
    expect(ids.size).toBe(200)
  })

  test('时钟回拨时夹紧并继续发号，不回绕、不抛错', () => {
    // 回拨来自 NTP 校时与容器迁移。抛错会让一次校时变成一串 500；
    // 回绕会发出重复 id，那是主键冲突，比排序偏差糟得多。
    const generator = new LegacyIdGenerator()
    const before = generator.next()
    const realNow = Date.now
    try {
      // 把时钟拨回 1 小时。
      Date.now = () => realNow() - 3600_000
      const after = Array.from({ length: 10 }, () => generator.next())
      for (const id of after) {
        expect(BigInt(id) > BigInt(before)).toBe(true)
      }
      expect(new Set(after).size).toBe(after.length)
    } finally {
      Date.now = realNow
    }
  })
})

describe('legacyBodyId', () => {
  test('字符串与数字都规范成十进制字符串', () => {
    expect(legacyBodyId('2')).toBe('2')
    expect(legacyBodyId('+2')).toBe('2')
    expect(legacyBodyId('0002')).toBe('2')
    expect(legacyBodyId(2)).toBe('2')
    // bigint 量级的字符串原样保留，不经 Number。
    expect(legacyBodyId('2080523674778288146')).toBe('2080523674778288146')
  })

  test('null 与缺键是 null，不是 0', () => {
    expect(legacyBodyId(null)).toBeNull()
    expect(legacyBodyId(undefined)).toBeNull()
  })

  test('超出安全整数的数字是「格式错误」，不是静默查错行', () => {
    // `{"id": 2123782952679591936}` 经 JSON.parse 已是 2123782952679592000。
    // 静默接受会按一个不存在的 id 去查/改，用户看到「角色不存在」而数据其实在。
    expect(() => legacyBodyId(2123782952679591936)).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('abc')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('1.0')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('9223372036854775808')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId({})).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId(true)).toThrow('请求参数 id 格式错误')
  })

  test('参数名进文案（delete-list 用 ids 之外的名字时要能区分）', () => {
    expect(() => legacyBodyId('abc', 'roleId')).toThrow('请求参数 roleId 格式错误')
  })
})
