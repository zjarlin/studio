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
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { ConnectionBinding, ThingBinding } from '../../shared/index.ts'

const DRIVER = 'IotDriverBinding'
const THING = 'IotThingBinding'

/**
 * 两条分页共用的投影。
 *
 * `id` / `ownerNodeId` / `thingModelId` / `connectionBindingId` 都是 `bigint`：
 * 描述符把它们投影成 `cast(… as text)`（见 `grm-db/backend/text.ts`），所以这里
 * 不必再手写 `CAST(... AS TEXT)`，也不必在行形状里区分「PG 给 string、sql.js 给 number」。
 */
const DRIVER_PROPERTIES = ['id', 'status', 'capabilityKey', 'capabilityVersion', 'configuration'] as const
const THING_PROPERTIES = [
  'id', 'status', 'thingModelId', 'connectionBindingId', 'capabilityKey', 'capabilityVersion', 'configuration',
] as const

/** `page` / `list-by-condition` 的排序（Kotlin 无 defaultOrders 时的兜底）。 */
const ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/** Jimmer `Int.MAX_VALUE` / -1 / 0 都表示「不限」。 */
const UNLIMITED = new Set([-1, 0, 2147483647])

/**
 * 本服务用到的连接面：只有谓词读端口。
 *
 * 收窄成 `Pick<Db, 'queries'>` 而不是整个 `Db`：写端口与装配入口出现在签名上
 * 就会有人「顺手」在读服务里写库。
 */
export type BindingPageDbConnection = Pick<Db, 'queries'>

export interface BindingPageQuery {
  readonly pageNo?: number | null
  readonly pageSize?: number | null
  readonly ownerNodeId?: string | null
}

@Single()
export class BindingPageService {
  private readonly db: BindingPageDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = connection
  }

  /**
   * 两条分页共用的取数：过滤 → 计数 → 排序 → 分页。
   *
   * 走 `db.queries()`（`createQuery(model, fn)` + `where(predicate)`）而不是
   * TypeORM 形状的 `repoOf(...).createQueryBuilder()`：判据是
   * {@link FieldFilter}（属性名 + 判据），列名由命名策略给，功能包一个字面量列名都不出现。
   *
   * 三段语义与迁移前逐字相同：
   * 1. `pageSize ∈ {-1, 0, MAX}` → 全量、按 `id DESC`、`total` 是真实行数；
   * 2. `pageNo < 1` → 空页（`total` 仍然真实）；
   * 3. 其余 → `count` + `range(limit, offset)`。
   */
  private async pageRows<Row>(
    model: string,
    properties: readonly string[],
    query: BindingPageQuery,
    tenantId: number | null,
  ): Promise<{ readonly rows: readonly Row[]; readonly total: number }> {
    const filters: FieldFilter[] = [{ kind: 'equals', property: 'deleted', value: 0 }]
    if (tenantId !== null) filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
    if (query.ownerNodeId) {
      filters.push({
        kind: 'equals',
        property: 'ownerNodeId',
        value: bindId(query.ownerNodeId) ?? query.ownerNodeId,
      })
    }
    const port: QueryPort<Row> = this.db.queries<Row>(model, properties)
    const total = await port.count({ filters })
    const { pageNo, pageSize } = normalizedPage(query)
    if (UNLIMITED.has(pageSize)) {
      return { rows: await port.list({ filters, orders: ID_DESC }), total }
    }
    // `pageNo < 1`：`normalizedPage()` 已经先抛了 400，这一条保留是为了与
    // 「将来放宽 normalizedPage」时的口径一致（空页而不是负 offset）。
    if (pageNo < 1) return { rows: [], total }
    const rows = await port.range({
      filters,
      orders: ID_DESC,
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
    })
    return { rows, total }
  }

  async driverPage(query: BindingPageQuery, tenantId: number | null): Promise<BindingPage<ConnectionBinding>> {
    const { rows, total } = await this.pageRows<DriverBindingRow>(
      DRIVER,
      DRIVER_PROPERTIES,
      query,
      tenantId,
    )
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
    const { rows, total } = await this.pageRows<ThingBindingRow>(
      THING,
      THING_PROPERTIES,
      query,
      tenantId,
    )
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

/**
 * 两条分页的行形状（属性名与描述符一致）。
 *
 * `id` 由端口 cast 成文本；`configuration` 是 `simple-json` 列，两种方言都回原文
 * 字符串（PG 的 `varchar`、sql.js 的 `TEXT`），所以 `jsonOf()` 同时收两种形态。
 */
interface DriverBindingRow {
  readonly id: unknown
  readonly status: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
}

interface ThingBindingRow {
  readonly id: unknown
  readonly status: unknown
  readonly thingModelId: unknown
  readonly connectionBindingId: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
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
