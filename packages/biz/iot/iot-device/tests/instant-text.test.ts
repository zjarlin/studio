import { describe, expect, test } from 'bun:test'

import { formatInstant, instantText, parseInstant } from '../shared/instant-text.ts'

/**
 * `java.time.Instant.toString()` 的逐字节等价物。
 *
 * ## 为什么值得单独一组用例
 *
 * 它的每一处偏离都是**信息丢失**，而且丢得很安静：
 *
 * | 库内值 | JDK | `toISOString()` |
 * | --- | --- | --- |
 * | 整秒 | `…:00Z` | `…:00.000Z`（多三位） |
 * | `…123456` | `…:00.123456Z`（6 位） | `…:00.123Z`（后三位没了） |
 *
 * 第二条在**任何** JS 侧的后处理里都补不回来 —— `Date` 只有毫秒。这就是读侧把
 * 时间列 `cast(… as text)` 的理由，也是这组用例存在的理由：判据必须在文本上。
 *
 * 期望值全部来自 JVM 实测（`wt_tele_probe`，`GET /iot/device/assembly/latest` 与
 * `/history` 的 `sampledAt`），不是按文档推的：
 *
 * - 整秒 → 无小数（`.000000` 与 `.000` 都不给）；
 * - `.100000` → `.100`（**3 位组**，不剥尾零）；
 * - `.440000` → `.440`；
 * - `.449170` → `.449170`（6 位，原样）；
 * - `.040297` → `.040297`。
 */
describe("Instant.toString() 的形状", () => {
  test("整秒不带 .000", () => {
    expect(instantText('2026-12-04 03:00:00+00')).toBe('2026-12-04T03:00:00Z')
    expect(instantText('2026-12-04T03:00:00Z')).toBe('2026-12-04T03:00:00Z')
    expect(instantText('2026-12-04 03:00:00.000000+00')).toBe('2026-12-04T03:00:00Z')
  })

  test("3 位组：.100000 → .100（不剥尾零）", () => {
    expect(instantText('2026-12-04 03:00:00.100000+00')).toBe('2026-12-04T03:00:00.100Z')
    expect(instantText('2026-12-04 03:00:00.440000+00')).toBe('2026-12-04T03:00:00.440Z')
    expect(instantText('2026-12-04 03:00:00.123000+00')).toBe('2026-12-04T03:00:00.123Z')
  })

  test("6 位组：微秒原样（这是 Date 补不回来的那三位）", () => {
    expect(instantText('2026-12-04 03:57:09.449170+00')).toBe('2026-12-04T03:57:09.449170Z')
    expect(instantText('2026-12-04 03:45:21.040297+00')).toBe('2026-12-04T03:45:21.040297Z')
    expect(instantText('2026-12-04 03:45:21.000001+00')).toBe('2026-12-04T03:45:21.000001Z')
  })

  test("1~2 位小数补到 3 位（JDK 的 3/6 位分组）", () => {
    expect(instantText('2026-12-04 03:00:00.1+00')).toBe('2026-12-04T03:00:00.100Z')
    expect(instantText('2026-12-04 03:00:00.12+00')).toBe('2026-12-04T03:00:00.120Z')
  })

  test("时区偏移归一成 UTC：+08 / +0800 / +08:00 与 Z 同结果", () => {
    const expected = '2026-12-04T03:00:00Z'
    expect(instantText('2026-12-04 11:00:00+08')).toBe(expected)
    expect(instantText('2026-12-04T11:00:00+0800')).toBe(expected)
    expect(instantText('2026-12-04T11:00:00+08:00')).toBe(expected)
    expect(instantText('2026-12-04T03:00:00Z')).toBe(expected)
  })

  test("sql.js 的整数毫秒也走同一条路（不带 .000）", () => {
    const millis = Date.UTC(2026, 11, 4, 3, 0, 0)
    expect(instantText(millis)).toBe('2026-12-04T03:00:00Z')
    expect(instantText(String(millis))).toBe('2026-12-04T03:00:00Z')
    // 带毫秒的照样给 3 位（`Date` 能表达的极限就是这里）。
    expect(instantText(millis + 123)).toBe('2026-12-04T03:00:00.123Z')
  })

  test("`Date` 实例只有毫秒精度：给 3 位、不给 .000", () => {
    expect(instantText(new Date(Date.UTC(2026, 11, 4, 3, 0, 0)))).toBe('2026-12-04T03:00:00Z')
    expect(instantText(new Date(Date.UTC(2026, 11, 4, 3, 0, 0, 120)))).toBe('2026-12-04T03:00:00.120Z')
    // 非法 Date 不给编造的时刻。
    expect(instantText(new Date(Number.NaN))).toBeNull()
  })

  test("null / undefined 给 null；解析不出的串原样回（让前端自己判断）", () => {
    expect(instantText(null)).toBeNull()
    expect(instantText(undefined)).toBeNull()
    expect(instantText('')).toBeNull()
    expect(instantText('not-a-time')).toBe('not-a-time')
  })

  test("parseInstant 保留原文的小数位数（决定能不能给 6 位）", () => {
    expect(parseInstant('2026-12-04 03:00:00+00')?.fractionDigits).toBe(0)
    expect(parseInstant('2026-12-04 03:00:00.1+00')?.fractionDigits).toBe(1)
    expect(parseInstant('2026-12-04 03:00:00.123456+00')?.fractionDigits).toBe(6)
    expect(parseInstant('nope')).toBeNull()
  })

  test("formatInstant 是纯函数：毫秒 + 位数 + 纳秒 → 串", () => {
    const millis = Date.UTC(2026, 11, 4, 3, 0, 0)
    expect(formatInstant(millis, 0, 0)).toBe('2026-12-04T03:00:00Z')
    expect(formatInstant(millis, 3, 0)).toBe('2026-12-04T03:00:00Z')
    // `epochMillis` 带毫秒（`Date` 的极限），`nanosecond` 是**完整**的秒以下纳秒数
    // （`parseInstant()` 把 `.449170` 变成 449_170_000）—— 第 4~6 位从后者取。
    expect(formatInstant(millis + 123, 6, 123_456_000)).toBe('2026-12-04T03:00:00.123456Z')
    // 同一份毫秒、位数不够时只出 3 位：第 4~6 位没有真值，不编。
    expect(formatInstant(millis + 123, 3, 123_456_000)).toBe('2026-12-04T03:00:00.123Z')
  })
})
