/**
 * 连接采集状态的四级判定，供 `/assembly/status` 与设备列表批量总览共用。
 *
 * 判据逐条对齐 Kotlin 原 SQL 的 `CASE`：DISABLED → WAITING → STALE → 存储状态。
 * 单独成文件是为了让「两个端点各自抄一遍 CASE」这件事不再发生 —— 抄错的症状是
 * 列表页显示正常、点进去状态页却说离线，而两边看起来都「有判据」。
 */

/** 超过 2 分钟没轮询算掉线。 */
export const STALE_MILLIS = 120_000

/** 批量总览与状态查询共用的最小行形状。 */
export interface CollectionStateLike {
  readonly configurationRevision?: unknown
  readonly nextPollAt?: unknown
  readonly state?: unknown
}

export function boolOf(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

export function epochMillisOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  const text = String(value).trim()
  if (/^\d+$/.test(text)) return Number(text)
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

export function effectiveConnectionStateOf(
  assemblyEnabled: boolean,
  connectionEnabled: boolean,
  revision: string,
  collection: CollectionStateLike | undefined,
  cutoff: number,
): string {
  if (!assemblyEnabled || !connectionEnabled) return 'DISABLED'
  if (
    collection === undefined
    || String(collection.configurationRevision ?? '') !== revision
  ) return 'WAITING'
  const nextPollAt = epochMillisOf(collection.nextPollAt)
  if (nextPollAt === null || nextPollAt < cutoff) return 'STALE'
  return String(collection.state ?? '')
}
