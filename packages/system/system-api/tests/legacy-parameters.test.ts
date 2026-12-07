/**
 * `?id=` / `?ids=` / 可选条件的解析判据 —— **旧协议入参的唯一实现**。
 *
 * ## 这份用例为什么在这个包（而不是某个业务包）
 *
 * 这些函数是 `/admin-api/**` 上二十来个端点共用的入参解析：`get?id=`、
 * `delete?id=`、`delete-list?ids=`、`?status=` 那些。它们的失败文案是**用户可见
 * 的契约** —— Kotlin 侧 `val id: Long by call.queryParameters` 由 Ktor 抛
 * `MissingRequestParameterException` / `ParameterConversionException`，
 * `PlatformWeb.kt` 翻成 `请求参数 <name> 不能为空` 与 `请求参数 <name> 格式错误`。
 *
 * 判据曾经散在三个地方各写一遍（`system-foundation` / `system-user` /
 * `iot-assembly` 的手写绑定写侧），于是同一次操作经不同端点给出不同的话。
 * 收敛到本包的 `legacy-parameters.ts` 之后，用例也跟着住在这里 —— 只要有人
 * 把「空串」判成「不能为空」，所有端点会同时变，红的必须只有这一处。
 *
 * ## 期望值来自真库实测
 *
 * 每条断言都是 `:48098` / `:48099`（JVM 侧两个对拍容器）上的实测输出，
 * 不是「按 REST 直觉推的」。下面几格是**看着不对但确实如此**的：
 *
 * | 请求 | JVM | 直觉为什么会错 |
 * | --- | --- | --- |
 * | `?id=`（空串） | 400 `格式错误`（**不是** `不能为空`） | 键在场、值是空串，Ktor 认为「填了但填错」 |
 * | 完全不带 `id` | 400 `不能为空` | —— |
 * | `?id=%2B16`（`+16`） | 200，按 `16` 查 | `Long.parseLong` 收前导正号 |
 * | `?ids=3,155` | 400 `格式错误`（**逗号不是分隔符**） | 前端的 `ids.join(',')` 是它自己的 bug |
 * | `?ids=3&ids=3` | 合法，两个（去重交给 service） | —— |
 * | `?status=`（空串） | 400 `格式错误` | 与 `id` 同一条判据 |
 *
 * `id` 与 `ids` 三档文案的**实测出处**在台账第五十四轮（`?id=` 的判定顺序、
 * Unicode 数字、枚举入参）；`ids` 的逗号那一格在第五十五轮。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacyOptionalLong,
  legacySingleParameter,
} from '../backend/index.ts'

/** 跑一次，回「抛没抛、抛哪句、成功值是什么」。 */
function attempt<T>(run: () => T): { readonly message: string | null; readonly value: T | null } {
  try {
    return { message: null, value: run() }
  } catch (error) {
    if (!isPlatformError(error)) throw error
    return { message: (error as Error).message, value: null }
  }
}

/** 一段 query → 一个 id（`get?id=` / `delete?id=` 走的就是这条链）。 */
function idOf(query: string): { readonly message: string | null; readonly value: string | null } {
  return attempt(() => legacyIdentifier(legacySingleParameter(new URLSearchParams(query), 'id'), 'id'))
}

describe('legacySingleParameter：重复键是 400，缺席是 null', () => {
  test('完全不带这个键 ⇒ null（「没填」，由调用方的 legacyIdentifier 判文案）', () => {
    expect(legacySingleParameter(new URLSearchParams(''), 'id')).toBeNull()
    // 别的键在场不算。
    expect(legacySingleParameter(new URLSearchParams('pageNo=1'), 'id')).toBeNull()
  })

  test('单个值原样返回（**不** trim、**不**解码第二次）', () => {
    expect(legacySingleParameter(new URLSearchParams('id=16'), 'id')).toBe('16')
    // `+` 在 query 里是空格，这里拿到的是 ` 16` —— `legacyIdentifier` 会判它格式错误。
    // 想要 `+16` 必须写 `%2B16`（下面那一组）。
    expect(legacySingleParameter(new URLSearchParams('id=+16'), 'id')).toBe(' 16')
    expect(legacySingleParameter(new URLSearchParams('id=%2B16'), 'id')).toBe('+16')
  })

  test('空串是「在场」（回空字符串），不是 null', () => {
    expect(legacySingleParameter(new URLSearchParams('id='), 'id')).toBe('')
  })

  /**
   * 与「CRUD 条件参数」的分工：Ktor 对**委托**参数（`by call.queryParameters`）
   * 的重复键抛 `ParameterConversionException`，而对
   * `request.queryParameters.entries().associate { … }` 那一路是「后覆盖前、
   * 取第一个」。两种语义都有人用，所以两个函数并存 —— 见下一条。
   */
  test('重复键 ⇒ 400 `请求参数 id 格式错误`', () => {
    expect(attempt(() => legacySingleParameter(new URLSearchParams('id=1&id=2'), 'id')))
      .toEqual({ message: '请求参数 id 格式错误', value: null })
    // 三个也是同一句。
    expect(attempt(() => legacySingleParameter(new URLSearchParams('id=1&id=2&id=3'), 'id')).message)
      .toBe('请求参数 id 格式错误')
  })

  test('legacyFirstParameter：重复键取第一个且**不报错**（两条通道不能统一）', () => {
    expect(legacyFirstParameter(new URLSearchParams('key=a&key=b'), 'key')).toBe('a')
    // 缺席 → null（与 legacySingleParameter 同）。
    expect(legacyFirstParameter(new URLSearchParams(''), 'key')).toBeNull()
    // 空串原样（由各自的业务判）。
    expect(legacyFirstParameter(new URLSearchParams('key='), 'key')).toBe('')
  })
})

describe('legacyIdentifier：`?id=` 五档文案', () => {
  test('不带 id ⇒ `请求参数 id 不能为空`', () => {
    expect(idOf('')).toEqual({ message: '请求参数 id 不能为空', value: null })
  })

  test('空串 ⇒ `请求参数 id 格式错误`（不是「不能为空」）', () => {
    // 这一格被前端分成两条不同提示（拼错 URL vs 没选行），合并会让原因消失。
    expect(idOf('id=')).toEqual({ message: '请求参数 id 格式错误', value: null })
  })

  test('abc / 1.0 / 前导空格 / 越 int64 ⇒ 同一句格式错误', () => {
    for (const query of [
      'id=abc',
      'id=1.0',
      'id=%2016%20',        // 前后空格：Kotlin 不接受，这里也不 trim
      'id=-',               // 只有符号
      'id=0x10',            // 十六进制不认
      'id=9223372036854775808', // int64 上界 + 1
    ]) {
      expect(idOf(query)).toEqual({ message: '请求参数 id 格式错误', value: null })
    }
  })

  test('重复键 ⇒ 格式错误（由 legacySingleParameter 抛）', () => {
    expect(idOf('id=1&id=2')).toEqual({ message: '请求参数 id 格式错误', value: null })
  })

  test('合法 id 原样返回十进制字符串；`+16` 归一成 `16`', () => {
    expect(idOf('id=880001')).toEqual({ message: null, value: '880001' })
    // 关键格：透传 `+16` 原文的话后续等值比较查不到那一行（回 false 而不是 true，
    // 且不报错）。`String.toLong()` 与这里同口径。
    expect(idOf('id=%2B16')).toEqual({ message: null, value: '16' })
    // int64 两端都合法。
    expect(idOf('id=9223372036854775807')).toEqual({ message: null, value: '9223372036854775807' })
    expect(idOf('id=-9223372036854775808')).toEqual({ message: null, value: '-9223372036854775808' })
  })

  test('19 位主键透传，不经 Number（过 Number 会丢精度）', () => {
    const huge = '2126533990740086784'
    // 先证明这一格真的会丢：Number 往返不等。
    expect(String(Number(huge))).not.toBe(huge)
    expect(idOf(`id=${huge}`)).toEqual({ message: null, value: huge })
  })

  test('Unicode 数字收（`Long.parseLong` 认 Nd 类）', () => {
    // 阿拉伯-印度数字 ٩١٢ ⇒ 912。真库实测 `GET /iot/device/get?id=٩١٢` 查到同一行。
    expect(legacyIdentifier('٩١٢', 'id')).toBe('912')
  })

  test('参数名进文案（`breadcrumb?nodeId=` 那一族）', () => {
    expect(attempt(() => legacyIdentifier(null, 'nodeId')).message).toBe('请求参数 nodeId 不能为空')
    expect(attempt(() => legacyIdentifier('abc', 'nodeId')).message).toBe('请求参数 nodeId 格式错误')
  })
})

describe('legacyIdentifiers：`?ids=` 的那几条边界', () => {
  test('不带 ids ⇒ `不能为空`；空串 ⇒ `格式错误`', () => {
    expect(attempt(() => legacyIdentifiers(new URLSearchParams(''))).message)
      .toBe('请求参数 ids 不能为空')
    expect(attempt(() => legacyIdentifiers(new URLSearchParams('ids='))).message)
      .toBe('请求参数 ids 格式错误')
  })

  test('`ids=3&ids=155` 合法，两个值按入参顺序', () => {
    expect(legacyIdentifiers(new URLSearchParams('ids=3&ids=155'))).toEqual(['3', '155'])
    // 重复值也照收：去重是 service 的事（Kotlin 侧 `distinct()`）。
    expect(legacyIdentifiers(new URLSearchParams('ids=3&ids=3'))).toEqual(['3', '3'])
  })

  /**
   * **逗号不是分隔符** —— 这条最容易踩。
   *
   * 前端的 `deleteRoleList()` 就是 `params: { ids: ids.join(',') }`，于是批量删除
   * 在 JVM 上**从来没成功过**（一直是 400）。这里照抄服务端的判定，不改前端：
   * 改前端是另一个仓库的发布节奏，而迁移的判据是「同一请求两端同结果」。
   */
  test('`ids=3,155` ⇒ 400（逗号不是分隔符）', () => {
    expect(attempt(() => legacyIdentifiers(new URLSearchParams('ids=3,155'))).message)
      .toBe('请求参数 ids 格式错误')
  })

  test('任意一个值非法 ⇒ 整批 400（不是跳过坏值）', () => {
    expect(attempt(() => legacyIdentifiers(new URLSearchParams('ids=3&ids=abc'))).message)
      .toBe('请求参数 ids 格式错误')
  })

  test('多值主键也是 64 位判据：19 位原样', () => {
    expect(legacyIdentifiers(new URLSearchParams('ids=2126533990740086784')))
      .toEqual(['2126533990740086784'])
  })

  test('参数名可换（`?categoryIds=` 那族）', () => {
    expect(attempt(() => legacyIdentifiers(new URLSearchParams(''), 'categoryIds')).message)
      .toBe('请求参数 categoryIds 不能为空')
    expect(legacyIdentifiers(new URLSearchParams('categoryIds=7'), 'categoryIds')).toEqual(['7'])
  })
})

describe('legacyOptionalInt / legacyOptionalLong：可选条件参数', () => {
  test('缺键 ⇒ null；空串 ⇒ 格式错误（给了键却没给值）', () => {
    expect(legacyOptionalInt(null, 'status')).toBeNull()
    expect(legacyOptionalInt(undefined, 'status')).toBeNull()
    expect(attempt(() => legacyOptionalInt('', 'status')).message).toBe('请求参数 status 格式错误')
    expect(legacyOptionalLong(null, 'deptId')).toBeNull()
    expect(attempt(() => legacyOptionalLong('', 'deptId')).message).toBe('请求参数 deptId 格式错误')
  })

  test('int32 与 int64 的分界：`2147483648` 在 optionalInt 上 400、在 optionalLong 上合法', () => {
    expect(attempt(() => legacyOptionalInt('2147483648', 'status')).message)
      .toBe('请求参数 status 格式错误')
    expect(legacyOptionalLong('2147483648', 'deptId')).toBe('2147483648')
  })

  test('前导正号收（`Long` 的 `+`）；负号收', () => {
    expect(legacyOptionalInt('+1', 'status')).toBe(1)
    expect(legacyOptionalInt('-1', 'status')).toBe(-1)
    expect(legacyOptionalLong('+101', 'deptId')).toBe('101')
  })

  test('小数 / 前导空格 / 越界都是格式错误', () => {
    for (const value of ['1.0', ' 1', 'abc', '99999999999999999999']) {
      expect(attempt(() => legacyOptionalLong(value, 'deptId')).message)
        .toBe('请求参数 deptId 格式错误')
    }
  })
})
