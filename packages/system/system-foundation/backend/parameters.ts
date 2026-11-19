/**
 * 协议入参的解析与文案。
 *
 * 单独一个文件而不是留在 `route.ts`：REST（`?id=…`）与 tRPC（`input.id`）都要解析
 * 同一批参数，而失败文案是**用户可见的契约** —— Kotlin 侧
 * `val id: Long by call.queryParameters` 由 Ktor 抛
 * `MissingRequestParameterException` / `ParameterConversionException`，
 * `PlatformWeb.kt` 把它们翻成 `请求参数 <name> 不能为空` 与 `请求参数 <name> 格式错误`。
 * 两处各写一遍，改文案时必然漏一处，于是同一次操作经两条入口给出两句不同的话。
 */

import { platformError } from '@zjarlin/platform-http/shared'

const INTEGER_PATTERN = /^[+-]?\d+$/

/** int32 上下界：Kotlin 侧这些参数是 `Int`，越界由 Ktor 判成「格式错误」。 */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/**
 * 有符号 64 位上界。
 *
 * 主键是 BIGINT（真库里有 `2080523674778288146`），按 int32 判会把真实行判成
 * 「格式错误」，所以这里按 64 位判。**但仍然接受 BigInt 能表示的任何十进制**：
 * 判据是数值范围而不是 `Number.isSafeInteger` —— 后者会把 `2080523674778288146`
 * 判成非法（它超过 2^53），而这个 id 在真库里真实存在。校验与传值都走字符串，
 * 不经 `Number`，因此不丢精度。
 */
const LONG_MAX = 9223372036854775807n
const LONG_MIN = -9223372036854775808n

/**
 * 主键形态的入参（`get?id=` 与 tRPC 的 `id`）。
 *
 * 与 Kotlin 逐字对齐的四条（真库逐条实测）：
 * - **完全没有这个参数** → `请求参数 <name> 不能为空`；
 * - `?id=`（空串）、`abc`、`1.0`、前后带空格、超出 bigint → `请求参数 <name> 格式错误`；
 * - `%2B16`（`+16`）**合法**，`String.toLong()` 收前导正号；
 * - `9223372036854775807` 合法（回 `data: null`），`9223372036854775808` 是格式错误。
 *
 * 返回值是**十进制字符串**，不是 number：19 位主键超过 2^53，转成 number 就再也
 * 查不回同一行（见 `rows.ts` 的 `longText` 注释）。
 */
export function identifierOf(value: string | null | undefined, parameter = 'id'): string {
  if (value === null || value === undefined) {
    throw platformError('validation', `请求参数 ${parameter} 不能为空`)
  }
  // 空串**不是**「没填」：Ktor 的 `queryParameters` 对 `?id=` 给出的是 `""`，
  // `String.toLong()` 在它上面抛 `ParameterConversionException` → 格式错误。
  // 真库实测 `get?id=` 就是 400 `请求参数 id 格式错误`，而完全不带 `id` 才是
  // `请求参数 id 不能为空`。这两条被前端分成不同提示，不能合并。
  //
  // 也不 trim：Kotlin 不接受前后空格，`id=%2016%20` 实测 400。
  return canonicalIntegerText(value, parameter)
}

/** 字典类型编码（`/system/dict-data/type?type=`）。 */
export function dictionaryTypeOf(value: string | null | undefined, parameter = 'type'): string {
  if (value === null || value === undefined) {
    throw platformError('validation', `请求参数 ${parameter} 不能为空`)
  }
  // 空白**不**报错：Kotlin `val type: String by call.queryParameters` 只要求键存在，
  // `?type=`（空串）与 `?type=%20` 都合法，落到查询上是「匹配不到任何行」→ `[]`。
  return value
}

/** 配置键（`/infra/config/get-value-by-key?key=`）。 */
export function configKeyOf(value: string | null | undefined, parameter = 'key'): string {
  if (value === null || value === undefined) {
    throw platformError('validation', `请求参数 ${parameter} 不能为空`)
  }
  return value
}

/**
 * 分页页码。
 *
 * `?pageNo=`（空串）与 `?pageNo=abc` 都是 400 `请求参数 pageNo 格式错误`，
 * 而不是「回退到默认 1」：Kotlin 侧 `val pageNo: Int? by call.queryParameters`
 * 在同一处抛错，静默回退会让前端把「参数写错」当成「数据为空」排查。
 *
 * `?pageNo=` 与「不传」的区别就是空串 vs null —— 前者报错、后者取默认值。
 */
export function pageNumberOf(value: string | null | undefined, fallback: number): number {
  if (value === null || value === undefined) {
    return fallback
  }
  return intOf(value, 'pageNo')
}

/** 每页数量。语义同 `pageNumberOf`。 */
export function pageSizeOf(value: string | null | undefined, fallback: number): number {
  if (value === null || value === undefined) {
    return fallback
  }
  return intOf(value, 'pageSize')
}

/** 可选的整型查询条件（`status` / `type`）；缺省返回 `null`。 */
export function optionalIntOf(
  value: string | null | undefined,
  parameter: string,
): number | null {
  if (value === null || value === undefined) {
    return null
  }
  return intOf(value, parameter)
}

/**
 * 可选的布尔查询条件（`visible`）。
 *
 * **只认 `true` / `false`**：`1`、`t`、`TRUE` 都是 400。Kotlin 侧走
 * `String.toBooleanStrict()`（`QueryValueConverter`），它只接受这两个字面量；
 * 用 `Boolean(value)` 兜底会把 `visible=0` 读成 `true`，那是**静默的错**。
 */
export function optionalBooleanOf(
  value: string | null | undefined,
  parameter: string,
): boolean | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value === 'true') return true
  if (value === 'false') return false
  throw platformError('validation', `请求参数 ${parameter} 格式错误`)
}

/**
 * 可选的文本条件；**空串等于「不传」**。
 *
 * 这条不是宽容而是对齐：`CrudQueryPredicates.values()` 会 `trim` 后丢掉空值，
 * 于是 `?category=` 与不带该参数在真库上都是 18 行（实测）。若这里把空串当成
 * 「找空分类」，列表页每清空一次筛选框就会突然变成 0 行。
 */
export function optionalTextOf(
  value: string | null | undefined,
  parameter: string,
): string | null {
  if (value === null || value === undefined) {
    return null
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return null
  }
  return trimmed
}

function intOf(value: string, parameter: string): number {
  const parsed = integerNumberOf(value, parameter)
  if (parsed < INT32_MIN || parsed > INT32_MAX) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed
}

/**
 * 十进制整数的词法 + 64 位范围校验，返回规范化的十进制字符串。
 *
 * 规范化（`BigInt` → `toString()`）而不是原样回传：`+16` / `007` 经 SQL 比较时
 * 两种方言的隐式转换规则不同（PostgreSQL 把字符串按 bigint 解析、sql.js 按列亲和性
 * 转数字），先归一就没有这层歧义。大数仍全程是字符串，不经过 `Number`。
 */
function canonicalIntegerText(value: string, parameter: string): string {
  if (!INTEGER_PATTERN.test(value)) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  const parsed = BigInt(value)
  if (parsed < LONG_MIN || parsed > LONG_MAX) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed.toString()
}

/** 同 `canonicalIntegerText`，但返回 number，并额外要求落在 int32 内。 */
function integerNumberOf(value: string, parameter: string): number {
  if (!INTEGER_PATTERN.test(value)) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed
}
