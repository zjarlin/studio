import { platformError } from '@zjarlin/platform-http-contract/shared'

const INT64_MIN = -(1n << 63n)
const INT64_MAX = (1n << 63n) - 1n
const DECIMAL_INTEGER = /^-?\d+$/

/**
 * 把上下文里的租户十进制原文规范成 `bigint` 的规范文本。
 *
 * PostgreSQL 的数值比较把 `02002` 与 `2002` 当成同一个租户，而关联投影和写守卫
 * 原本按字符串比较，于是同一请求会“主表能读、写更新却 403”。所有契约读写入口
 * 在进入过滤或比较前都过一次本函数，避免两套身份口径并存。
 */
export function canonicalTenantId(value: string | null): string | null {
  if (value === null) return null
  if (!DECIMAL_INTEGER.test(value)) {
    throw platformError('validation', '租户编号必须是十进制整数')
  }
  const parsed = BigInt(value)
  if (parsed < INT64_MIN || parsed > INT64_MAX) {
    throw platformError('validation', '租户编号超出 bigint 范围')
  }
  return parsed.toString()
}
