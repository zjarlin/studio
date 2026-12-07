/**
 * `GET /iot/home/dashboard` 的统计内核。
 *
 * 页面上的四个数字和两张图都在这里一次算完：产品/设备总数、分类计数、今日新增、
 * 设备运行时五态。旧页面调的 `/iot/statistics/get-summary` 在 TS 后端没有实现，
 * 而上下行消息量在当前的库里也没有生产者，所以那两个端点不再出现在页面上。
 *
 * 读端口只用 `db.pages()`（按描述符、零裸 SQL），统计在 JS 内归并：
 * `grm-db` 没有 GROUP BY 端口，把聚合写成裸 SQL 会绕开方言与租户判据。
 */
import type { Db, TableFilter } from '@zjarlin/grm-db/backend'
import {
  OverviewAlarm,
  OverviewDeviceCategory,
  OverviewDeviceCategoryMapping,
  OverviewProduct,
  OverviewProductCategory,
  type AlarmOverviewView,
  type DeviceStatusCountView,
  type HomeDashboardView,
} from '../model/overview-model.ts'
import { allRowsOf, runtimeStatusesOf, type RuntimeDeviceStatus } from './runtime-status.ts'

interface ProductRow {
  readonly id: unknown
  readonly categoryId: unknown
  readonly createTime: unknown
}

interface CategoryRow {
  readonly id: unknown
  readonly name: unknown
}

interface MappingRow {
  readonly deviceId: unknown
  readonly categoryId: unknown
}

export interface DashboardQuery {
  /** 可选：只统计这个设备分类下的设备（工单页按分类筛选时用）。 */
  readonly categoryId?: string | null
}

/** 概览统计一次读完整批业务表；数据量是台账数量级，不做分页接口。 */
export async function dashboardOf(
  db: Pick<Db, 'pages'>,
  tenantId: number | null,
  query: DashboardQuery = {},
): Promise<HomeDashboardView> {
  const productFilters: TableFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]
  if (tenantId !== null) {
    productFilters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  // 两张分类表是极简台账，实测没有 `deleted` / `tenant_id`（见 overview-model 的注释）。
  // 它们的行就是全部分类，不加可见性过滤 —— 加了的后果不是「少算」，而是 SQL 引用
  // 不存在的列直接 500。租户隔离由产品 / 设备的 tenant_id 负责。
  const [products, productCategories, deviceCategories, statuses, alarms] = await Promise.all([
    allRowsOf<ProductRow>(db, OverviewProduct.name, ['id', 'categoryId', 'createTime'], productFilters),
    allRowsOf<CategoryRow>(db, OverviewProductCategory.name, ['id', 'name'], []),
    allRowsOf<CategoryRow>(db, OverviewDeviceCategory.name, ['id', 'name'], []),
    runtimeStatusesOf(db, tenantId),
    activeAlarmsOf(db, tenantId),
  ])

  const categoryId = textOrNull(query.categoryId)
  const devices = categoryId === null
    ? statuses
    : await filterDevicesByCategory(db, statuses, categoryId)
  const mappings = await allRowsOf<MappingRow>(db, OverviewDeviceCategoryMapping.name, [
    'deviceId', 'categoryId',
  ], [])

  const productCategoryNameById = new Map(productCategories.map((row) => [String(row.id), textOrNull(row.name)]))
  const deviceCategoryNameById = new Map(deviceCategories.map((row) => [String(row.id), textOrNull(row.name)]))
  const productCountsByCategory: Record<string, number> = {}
  for (const product of products) {
    const id = textOrNull(product.categoryId)
    const key = id === null ? '未分类' : (productCategoryNameById.get(id) ?? id)
    productCountsByCategory[key] = (productCountsByCategory[key] ?? 0) + 1
  }

  const categoriesByDevice = new Map<string, string[]>()
  for (const mapping of mappings) {
    const id = textOrNull(mapping.categoryId)
    if (id === null) continue
    const deviceId = String(mapping.deviceId)
    const list = categoriesByDevice.get(deviceId)
    if (list === undefined) categoriesByDevice.set(deviceId, [id])
    else list.push(id)
  }
  const deviceCountsByCategory: Record<string, number> = {}
  for (const device of devices) {
    const ids = categoriesByDevice.get(device.deviceId) ?? []
    if (ids.length === 0) {
      deviceCountsByCategory['未分类'] = (deviceCountsByCategory['未分类'] ?? 0) + 1
      continue
    }
    for (const id of ids) {
      const key = deviceCategoryNameById.get(id) ?? id
      deviceCountsByCategory[key] = (deviceCountsByCategory[key] ?? 0) + 1
    }
  }

  const today = startOfToday()
  return {
    productCategoryCount: productCategories.length,
    productCount: products.length,
    deviceCategoryCount: deviceCategories.length,
    deviceCount: devices.length,
    productTodayCount: products.filter((row) => isToday(row.createTime, today)).length,
    deviceTodayCount: devices.filter((device) => isToday(device.createdAt, today)).length,
    productCountsByCategory,
    deviceCountsByCategory,
    deviceStatus: statusViewOf(devices),
    alarm: alarms,
  }
}

/** 告警行在概览里只取这三列。 */
interface AlarmRow {
  readonly deviceId: unknown
  readonly alarmStatus: unknown
  readonly alarmLevel: unknown
}

/** 活跃告警的生命周期状态：与 `iot-alert` 的通知判据一致，RECOVERED 不算。 */
const ACTIVE_ALARM_STATUSES: readonly string[] = ['ACTIVE', 'ACKNOWLEDGED']

/**
 * 活跃告警统计：条数 + 去重设备数 + 按级别分组。
 *
 * 判据与 `iot-alert/fault-alarm-operation.ts` 的 `countOf` 一致：
 * `deleted <> 1` + 租户等值（`tenantId` 为 null 时不加）。活跃行再按 `alarm_status`
 * 收窄到 ACTIVE/ACKNOWLEDGED —— 用 `oneOf`（`db.pages()` 的 TableFilter 字段是
 * `values`，不是 `value`）。
 *
 * 设备数按 `device_id` 去重；`device_id IS NULL` 的告警（规则没绑到具体设备）仍计入
 * `activeCount` 与级别分布，但不计入设备数。
 */
async function activeAlarmsOf(
  db: Pick<Db, 'pages'>,
  tenantId: number | null,
): Promise<AlarmOverviewView> {
  const filters: TableFilter[] = [
    { kind: 'notEquals', property: 'deleted', value: 1 },
    { kind: 'oneOf', property: 'alarmStatus', values: [...ACTIVE_ALARM_STATUSES] },
  ]
  if (tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  const rows = await allRowsOf<AlarmRow>(
    db, OverviewAlarm.name, ['deviceId', 'alarmStatus', 'alarmLevel'], filters,
  )
  const devices = new Set<string>()
  const countsByLevel: Record<string, number> = {}
  for (const row of rows) {
    const deviceId = textOrNull(row.deviceId)
    if (deviceId !== null) devices.add(deviceId)
    const level = textOrNull(row.alarmLevel) ?? '未分级'
    countsByLevel[level] = (countsByLevel[level] ?? 0) + 1
  }
  return {
    activeCount: rows.length,
    deviceCount: devices.size,
    countsByLevel,
  }
}

/** 五态计数；与 `/iot/home/statusCount` 同一判据，页面两处永远一致。 */
export function statusViewOf(statuses: readonly RuntimeDeviceStatus[]): DeviceStatusCountView {
  const counts = { state0: 0, state1: 0, state2: 0, state3: 0, state4: 0 }
  for (const item of statuses) counts[item.status] += 1
  return {
    total: String(statuses.length),
    state0: String(counts.state0),
    state1: String(counts.state1),
    state2: String(counts.state2),
    state3: String(counts.state3),
    state4: String(counts.state4),
  }
}

async function filterDevicesByCategory(
  db: Pick<Db, 'pages'>,
  statuses: readonly RuntimeDeviceStatus[],
  categoryId: string,
): Promise<readonly RuntimeDeviceStatus[]> {
  const rows = await allRowsOf<MappingRow>(db, OverviewDeviceCategoryMapping.name, [
    'deviceId', 'categoryId',
  ], [{ kind: 'equals', property: 'categoryId', value: categoryId }])
  const ids = new Set(rows.map((row) => String(row.deviceId)))
  return statuses.filter((item) => ids.has(item.deviceId))
}

function startOfToday(): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

function isToday(value: unknown, since: number): boolean {
  const text = textOrNull(value)
  if (text === null) return false
  const parsed = Date.parse(text.includes('T') ? text : text.replace(' ', 'T'))
  return Number.isFinite(parsed) && parsed >= since
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value)
}
