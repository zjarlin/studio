import type { DeviceDataQuery, IotDeviceDataRecord } from '../../shared/index.ts'
import { timeValue } from './format.ts'

export const DEFAULT_PAGE_SIZE = 10
export const MAX_PAGE_SIZE = 100_000

export const text = (value: unknown): string => (value === undefined || value === null ? '' : String(value))

/** 编号比较一律按字符串：后端 Long 在 JSON 里可能是字符串，前端也可能传数字。 */
export const sameId = (left: unknown, right: unknown): boolean => {
  const value = text(left)
  return value !== '' && value === text(right)
}

export function toPositiveInteger(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

/** 把页面/宿主传来的宽松参数收成 SPI 的查询形状；空串与 undefined 都不下发。 */
export function normalizeQuery(params: DeviceDataQuery = {}): DeviceDataQuery {
  const query: DeviceDataQuery = {
    pageNo: toPositiveInteger(params.pageNo, 1),
    pageSize: toPositiveInteger(params.pageSize, DEFAULT_PAGE_SIZE)
  }
  for (const key of ['deviceId', 'attributeKey', 'from', 'to'] as const) {
    const value = params[key]
    if (value !== undefined && value !== null && text(value).trim() !== '') {
      ;(query as Record<string, unknown>)[key] = value
    }
  }
  return query
}

/** 过滤语义与后端 `list-by-condition` 对齐：编号等值、属性标识子串、时间区间闭区间。 */
export function matchesQuery(record: IotDeviceDataRecord, query: DeviceDataQuery): boolean {
  const deviceId = text(query.deviceId).trim()
  if (deviceId && !sameId(record.deviceId, deviceId)) return false

  const keyword = text(query.attributeKey).trim().toLowerCase()
  if (keyword && !text(record.attributeKey).toLowerCase().includes(keyword)) return false

  const at = timeValue(record.uploadTime)
  if (query.from !== undefined && query.from !== null && text(query.from) !== '' && at < timeValue(query.from)) return false
  if (query.to !== undefined && query.to !== null && text(query.to) !== '' && at > timeValue(query.to)) return false
  return true
}

/** 采集时间倒序；同一时间按 id 倒序，翻页才不会因为并列时间跳行。 */
export function sortRecords(records: readonly IotDeviceDataRecord[]): IotDeviceDataRecord[] {
  return [...records].sort((left, right) => {
    const byTime = timeValue(right.uploadTime) - timeValue(left.uploadTime)
    if (byTime !== 0) return byTime
    return text(right.id).localeCompare(text(left.id), undefined, { numeric: true })
  })
}

export function pageRecords(
  records: readonly IotDeviceDataRecord[],
  query: DeviceDataQuery
): { list: IotDeviceDataRecord[]; total: number } {
  const matched = records.filter((record) => matchesQuery(record, query))
  const sorted = sortRecords(matched)
  const pageNo = toPositiveInteger(query.pageNo, 1)
  const pageSize = toPositiveInteger(query.pageSize, DEFAULT_PAGE_SIZE)
  const start = (pageNo - 1) * pageSize
  return { list: sorted.slice(start, start + pageSize), total: sorted.length }
}
