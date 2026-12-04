import { describe, expect, test } from 'bun:test'
import { parseJsonPreservingIntegers } from '@zjarlin/platform-http/shared'
import {
  coerceIntegerText,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyBodyTextArray,
  receiveCrudWriteBody,
  textOf,
} from '../backend/index.ts'

/**
 * 请求体里 19 位整数的**原文保真**：解析层打标记、读取层取原文。
 *
 * ## 这条缺陷长什么样（实测，同一份库 `wt_tele_probe`）
 *
 * ```
 * POST /iot/product/create {"id":8120000000000000101,"name":"n1"}
 * JVM → 落库 8120000000000000101   ✔
 * TS  → 落库 8120000000000000000   ✘（create 落**另一行**、upsert 把别的行改了、
 *                                    list-by-condition 回 400「请求参数 id 格式错误」）
 * ```
 *
 * 根因不在业务层：`JSON.parse` 把 19 位整数读成 IEEE754 双精度，
 * `2120767884497321984` → `2120767884497322000` —— **解析那一刻**就丢了。
 * 所以判据在 `receiveCrudWriteBody`（以及平台层另两条接收通道），
 * 下游读取器通过 `exactIntegerTextOf()` 把原文取回来。
 *
 * ## 为什么这些断言不能只测「读取器接受字符串」
 *
 * 字符串形态**本来**就能过（`{"id":"812…"}` 一直是好的）。缺陷只在**数字形态**上，
 * 而前端 `avue-crud` 的数字列交的就是原生数字 —— 所以这里全部用
 * `receiveCrudWriteBody(...)` 走真实入口，而不是手工把字符串塞进 body。
 * 把入口换回朴素 `JSON.parse`，下面的断言会**成片变红**。
 */

/** 真实入口：原文 → 请求体对象（与 `@Single(ApiController)` 里的调用同一路径）。 */
function bodyOf(json: string): Readonly<Record<string, unknown>> {
  return receiveCrudWriteBody(json)
}

describe('receiveCrudWriteBody：19 位整数换成保真标记', () => {
  test('`legacyBodyLong` 给出原文，不是被舍过的邻近值', () => {
    // JVM 侧同一份请求体落库 8120000000000000101（实测）。
    const body = bodyOf('{"id":8120000000000000101}')
    expect(legacyBodyLong(body, 'id')).toBe('8120000000000000101')
    // 朴素 `JSON.parse` 会给 `8120000000000000000` —— 一条指向别的行的 id。
    expect(String(JSON.parse('{"id":8120000000000000101}').id)).toBe('8120000000000000000')
  })

  test('`legacyBodyInt` 对 19 位整数仍按 int32 越界报错（位宽判据没有被放宽）', () => {
    const body = bodyOf('{"sort":8120000000000000101}')
    // 保真只解决「原文是多少」，不解决「这一列收得下吗」：Int 越界照旧 400。
    expect(() => legacyBodyInt(body, 'sort')).toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('`legacyBodyText` 给出原始 token 文本（Jackson 的 StringDeserializer 同口径）', () => {
    const body = bodyOf('{"productKey":2120767884497321984}')
    expect(legacyBodyText(body, 'productKey')).toBe('2120767884497321984')
  })

  test('`legacyBodyTextArray` 的元素同样给原文（`websites` / `roles` 那一族）', () => {
    const body = bodyOf('{"ids":[8120000000000000123,"x",null]}')
    expect(legacyBodyTextArray(body, 'ids')).toEqual(['8120000000000000123', 'x', null])
  })

  test('安全整数 / 小数 / 字符串 / 布尔一律走原路：标记不越界', () => {
    const body = bodyOf('{"safe":9007199254740991,"small":42,"ratio":1.5,"text":"5","flag":true}')
    expect(legacyBodyLong(body, 'safe')).toBe('9007199254740991')
    expect(legacyBodyLong(body, 'small')).toBe('42')
    // 小数按 Jackson 的 `Long?` 截断（`1.5` → `1`）—— 标记**没有**把这支接管。
    expect(legacyBodyLong(body, 'ratio')).toBe('1')
    expect(legacyBodyLong(body, 'text')).toBe('5')
    // 布尔进 `Long`：Jackson 400（`BooleanDeserializer` 反向才收）。
    expect(() => legacyBodyLong(body, 'flag')).toThrow()
  })

  test('超出 int64 的 21 位整数是 400，不是「写进一个巨大的数」', () => {
    const body = bodyOf('{"id":123456789012345678901}')
    expect(() => legacyBodyLong(body, 'id')).toThrow()
  })
})

describe('list-by-condition 通道：coerceIntegerText / textOf', () => {
  test('`coerceIntegerText` 对标记给精确值（19 位不再被舍）', () => {
    // `POST /iot/product/list-by-condition {"id":812…}` 在修前是 400
    // 「请求参数 id 格式错误」：`Math.trunc(2120767884497322000)` 不是安全整数。
    const body = parseJsonPreservingIntegers('{"id":8120000000000000101}') as Record<string, unknown>
    expect(coerceIntegerText(body.id, 64)).toEqual({ kind: 'value', text: '8120000000000000101' })
  })

  test('`coerceIntegerText` 对普通 number 的既有判据不变（截断 / 边界 / 字面量 null）', () => {
    expect(coerceIntegerText(112.9, 64)).toEqual({ kind: 'value', text: '112' })
    expect(coerceIntegerText(-0.5, 64)).toEqual({ kind: 'value', text: '0' })
    expect(coerceIntegerText('null', 64)).toEqual({ kind: 'absent' })
    expect(coerceIntegerText('1.5', 64)).toEqual({ kind: 'invalid' })
    expect(coerceIntegerText(2 ** 31, 32)).toEqual({ kind: 'invalid' })
    expect(coerceIntegerText(2 ** 31, 64)).toEqual({ kind: 'value', text: '2147483648' })
  })

  test('`textOf` 对标记给原文（`{"productKey":2126…984}` 按那一串查）', () => {
    const body = parseJsonPreservingIntegers('{"productKey":2120767884497321984,"n":42,"b":true}')
    expect(textOf((body as Record<string, unknown>).productKey)).toBe('2120767884497321984')
    // 非标记标量照旧（这条分支的存在本身就是「不要在 number 上乱判」的守卫）。
    expect(textOf((body as Record<string, unknown>).n)).toBe('42')
    expect(textOf((body as Record<string, unknown>).b)).toBe('true')
    expect(textOf(null)).toBeNull()
    expect(textOf({})).toBeNull()
  })
})
