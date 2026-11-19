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
