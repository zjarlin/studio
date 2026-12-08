/**
 * `/tunnel/list` 查询串的归一化规则。
 *
 * 页面、Eden 客户端和 Elysia 路由必须看到同一份结果：非法枚举、空串和
 * 非正数一律视为「没传」，由引擎使用默认值，而不是让请求失败。这里的
 * 判据与旧 `queryOf(URLSearchParams)` 逐字一致，避免迁移到 Eden 后悄悄
 * 改变已有页面的回退行为。
 */
import type { TunnelQuery } from './models.ts'

/** 取第一个值并去掉首尾空白；空串与空数组按没传处理。 */
function firstText(raw: unknown): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

/** 把 Elysia / `URLSearchParams` 给出的原始查询对象收窄成契约形状。 */
export function normalizeTunnelQuery(raw: Readonly<Record<string, unknown>>): TunnelQuery {
  const query: {
    -readonly [K in keyof TunnelQuery]: TunnelQuery[K]
  } = {}

  const search = firstText(raw.search)
  if (search !== undefined) query.search = search

  const visibility = firstText(raw.visibility)
  if (visibility === 'internal' || visibility === 'public') query.visibility = visibility

  const sort = firstText(raw.sort)
  if (sort === 'alias' || sort === 'visibility' || sort === 'host' || sort === 'port') query.sort = sort

  const order = firstText(raw.order)
  if (order === 'asc' || order === 'desc') query.order = order

  const page = firstText(raw.page)
  if (page !== undefined) {
    const parsed = Number(page)
    if (Number.isFinite(parsed) && parsed > 0) query.page = parsed
  }

  const pageSize = firstText(raw.pageSize)
  if (pageSize !== undefined) {
    const parsed = Number(pageSize)
    if (Number.isFinite(parsed) && parsed > 0) query.pageSize = parsed
  }

  return query
}

/** 旧路由仍从 `Request.url` 读查询串；这里只保留第一个同名值。 */
export function tunnelQueryOf(params: URLSearchParams): TunnelQuery {
  const raw: Record<string, unknown> = {}
  for (const key of new Set(params.keys())) {
    const value = params.get(key)
    if (value !== null) raw[key] = value
  }
  return normalizeTunnelQuery(raw)
}
