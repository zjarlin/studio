/**
 * 协议接入绑定分页：`GET /iot/driver-binding/page` 与 `GET /iot/thing-binding/page`。
 *
 * Kotlin 侧这两条是通用 `CrudController.page` 生成的，契约里 driver-binding 只
 * 声明了 `ownerNodeId` 一个 queryField，thing-binding 的 queryFields 是空的。
 * 前端 ingestion 首屏两条都带 `ownerNodeId` 来取当前装配的绑定（见
 * `HttpIotIngestionService.bootstrap()`），所以这里**两边都按 ownerNodeId 过滤** ——
 * 这与 Kotlin 的 thing-binding 契约有意的偏差，否则首屏会混入其它资产的绑定。
 *
 * 其余口径按 Kotlin `PersistentCrudOperations.page`：
 *
 * - `deleted = 0` 固定（BaseDeleted 的逻辑删除），`status` 不过滤；
 * - 有访客租户时 `tenant_id = :visitTenantId`，无租户上下文时不过滤；
 * - 缺省 `pageNo=1` / `pageSize=10`，`pageSize=-1|0|2147483647` 表示全量；
 * - 无 defaultOrders，按 id DESC；
 * - 返回 `{ list, total }`，`total` 是字符串（Kotlin `PageResult` 的 Long 序列化器）。
 *
 * 投影与条件都走 `grm-db` 的 `queries()`：属性名是模型属性（驼峰），编号列由
 * 描述符自动 `cast(… as text)`，不再手写别名与 `CAST`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type FieldFilter } from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { ConnectionBinding, ThingBinding } from '../../shared/index.ts'

const DRIVER = 'IotDriverBinding'
const THING = 'IotThingBinding'
const DRIVER_PROPERTIES = [
  'id', 'status', 'capabilityKey', 'capabilityVersion', 'configuration',
] as const
const THING_PROPERTIES = [
  'id', 'status', 'thingModelId', 'connectionBindingId', 'capabilityKey',
  'capabilityVersion', 'configuration',
] as const
/** Jimmer `Int.MAX_VALUE` / -1 / 0 都表示「不限」。 */
const UNLIMITED = new Set([-1, 0, 2147483647])

/** 两条分页共用的读端口：只读，不给 `writes()` 那把刀。 */
export interface BindingPageDbConnection extends Pick<Db, 'queries'> {}

export interface BindingPageQuery {
  readonly pageNo?: number | null
  readonly pageSize?: number | null
  readonly ownerNodeId?: string | null
}

@Single()
export class BindingPageService {
  constructor(@inject(GRM_DB) private readonly db: BindingPageDbConnection) {}

  async driverPage(query: BindingPageQuery, tenantId: number | null): Promise<BindingPage<ConnectionBinding>> {
    const filters = filtersOf(query, tenantId)
    const port = this.db.queries<DriverRow>(DRIVER, DRIVER_PROPERTIES)
    const total = await port.count({ filters })
    const { pageNo, pageSize } = normalizedPage(query)
    const rows = UNLIMITED.has(pageSize)
      ? await port.list({ filters, orders: ID_DESC })
      : pageNo < 1 ? []
        : await port.range({
          filters, orders: ID_DESC, limit: pageSize, offset: (pageNo - 1) * pageSize,
        })
    return {
      list: rows.map((row) => ({
        id: text(row.id),
        status: numberOr(row.status, 1),
        ...(nullText(row.capabilityKey) === null ? {} : { capabilityKey: nullText(row.capabilityKey)! }),
        ...(nullText(row.capabilityVersion) === null ? {} : { capabilityVersion: nullText(row.capabilityVersion)! }),
        configuration: jsonOf(row.configuration),
      })),
      total: String(total),
    }
  }

  async thingPage(query: BindingPageQuery, tenantId: number | null): Promise<BindingPage<ThingBinding>> {
    const filters = filtersOf(query, tenantId)
    const port = this.db.queries<ThingRow>(THING, THING_PROPERTIES)
    const total = await port.count({ filters })
    const { pageNo, pageSize } = normalizedPage(query)
    const rows = UNLIMITED.has(pageSize)
      ? await port.list({ filters, orders: ID_DESC })
      : pageNo < 1 ? []
        : await port.range({
          filters, orders: ID_DESC, limit: pageSize, offset: (pageNo - 1) * pageSize,
        })
    return {
      list: rows.map((row) => ({
        id: text(row.id),
        status: numberOr(row.status, 1),
        thingModelId: text(row.thingModelId),
        ...(nullText(row.connectionBindingId) === null ? {} : { connectionBindingId: nullText(row.connectionBindingId)! }),
        ...(nullText(row.capabilityKey) === null ? {} : { capabilityKey: nullText(row.capabilityKey)! }),
        ...(nullText(row.capabilityVersion) === null ? {} : { capabilityVersion: nullText(row.capabilityVersion)! }),
        configuration: jsonOf(row.configuration),
      })),
      total: String(total),
    }
  }
}

const ID_DESC: readonly { readonly property: string; readonly direction: 'desc' }[] = [
  { property: 'id', direction: 'desc' },
]

/** `deleted = 0` + 访客租户 + 可选 ownerNodeId，两条分页共用同一组判据。 */
function filtersOf(query: BindingPageQuery, tenantId: number | null): readonly FieldFilter[] {
  const filters: FieldFilter[] = [{ kind: 'equals', property: 'deleted', value: 0 }]
  if (tenantId !== null) filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
  if (query.ownerNodeId) {
    filters.push({ kind: 'equals', property: 'ownerNodeId', value: query.ownerNodeId })
  }
  return filters
}

export interface BindingPage<T> {
  readonly list: readonly T[]
  readonly total: string
}

function normalizedPage(query: BindingPageQuery): { readonly pageNo: number; readonly pageSize: number } {
  const pageNo = query.pageNo ?? 1
  const pageSize = query.pageSize ?? 10
  if (!Number.isInteger(pageNo) || pageNo < 1 || !Number.isInteger(pageSize)) {
    throw platformError('validation', '分页参数无效')
  }
  return { pageNo, pageSize }
}

interface DriverRow {
  readonly id: unknown
  readonly status: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
}

interface ThingRow extends DriverRow {
  readonly thingModelId: unknown
  readonly connectionBindingId: unknown
}

function jsonOf(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {}
  if (typeof value !== 'string') {
    return typeof value === 'object' ? value as Record<string, unknown> : {}
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) return {}
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

function numberOr(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return value === null || value === undefined || !Number.isFinite(parsed) ? fallback : parsed
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function nullText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
