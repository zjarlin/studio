/**
 * 协议入参的解析与文案。
 *
 * 单独一个文件而不是留在 `route.ts`：REST（`?id=…`）与 tRPC（`input.id`）都要解析
 * 同一个菜单编号，而两条失败文案是用户可见的契约 —— Kotlin
 * `val id: Long by call.queryParameters` 由 Ktor 抛 `MissingRequestParameterException`
 * / `ParameterConversionException`，`PlatformWeb.kt` 把它们翻成
 * `请求参数 id 不能为空` 与 `请求参数 id 格式错误`。两处各写一遍，改文案时必然漏一处。
 */

import { platformError } from '@zjarlin/platform-http/shared'

const INTEGER_PATTERN = /^[+-]?\d+$/

/**
 * `metadata/exists|reset` 的 `id`。
 *
 * 上限是 `Number.MAX_SAFE_INTEGER` 而不是 int32：菜单主键是 BIGINT，真库里存在
 * `9000000000021`（`system_menu.id` 的最大值），按 int32 判会把真实菜单判成
 * 「格式错误」。超过安全整数时也只能报「格式错误」—— 这是本实现在协议上的已知边界，
 * 记在 `docs/features/ts-backend-migration/migration-ledger.md`；
 * 要真正支持 2^53 以上的主键得让整条链路改用 BigInt，
 * 而那会波及 `el-tree` 的 `node-key` 与所有前端比较，不是这一个函数能定的。
 */
export function menuIdOf(value: string | null | undefined): number {
  if (value === null || value === undefined || value.trim().length === 0) {
    throw platformError('validation', '请求参数 id 不能为空')
  }
  const text = value.trim()
  if (!INTEGER_PATTERN.test(text)) {
    throw platformError('validation', '请求参数 id 格式错误')
  }
  const parsed = Number(text)
  if (!Number.isSafeInteger(parsed)) {
    throw platformError('validation', '请求参数 id 格式错误')
  }
  return parsed
}
