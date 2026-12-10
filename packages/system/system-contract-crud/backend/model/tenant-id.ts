import { canonicalTenantId as canonicalTenantIdOf } from '@zjarlin/platform-http-contract/shared'

/**
 * 把上下文里的租户十进制原文规范成 `bigint` 的规范文本。
 *
 * PostgreSQL 的数值比较把 `02002` 与 `2002` 当成同一个租户，而关联投影和写守卫
 * 原本按字符串比较，于是同一请求会“主表能读、写更新却 403”。所有契约读写入口
 * 在进入过滤或比较前都过一次本函数，避免两套身份口径并存。
 */
export function canonicalTenantId(value: string | null): string | null {
  return canonicalTenantIdOf(value)
}
