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
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { LegacyQueryBuilder as SelectQueryBuilder, ObjectLiteral } from '@zjarlin/ts-grm-ext'
import type { ConnectionBinding, ThingBinding } from '../../shared/index.ts'
import type { AssemblyDbConnection } from './assembly-view-service.ts'

const DRIVER = 'IotDriverBinding'
const DRIVER_ALIAS = 'b'
const THING = 'IotThingBinding'
const THING_ALIAS = 't'
/** Jimmer `Int.MAX_VALUE` / -1 / 0 都表示「不限」。 */
const UNLIMITED = new Set([-1, 0, 2147483647])

export interface BindingPageQuery {
  readonly pageNo?: number | null
  readonly pageSize?: number | null
  readonly ownerNodeId?: string | null
}

@Single()
export class BindingPageService {
  private readonly db: AssemblyDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  async driverPage(query: BindingPageQuery, tenantId: number | null): Promise<BindingPage<ConnectionBinding>> {
    const manager = await this.db.manager()
    const where = (qb: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => {
      qb.where('b.deleted = :deleted', { deleted: 0 })
      if (tenantId !== null) qb.andWhere('b.tenantId = :tenantId', { tenantId })
      if (query.ownerNodeId) {
        qb.andWhere('CAST(b.ownerNodeId AS TEXT) = :ownerNodeId', {
          ownerNodeId: bindId(query.ownerNodeId) ?? query.ownerNodeId,
        })
      }
      return qb
    }
    const columns = (qb: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => qb
      .select([])
      .addSelect('CAST(b.id AS TEXT)', 'id')
      .addSelect('b.status', 'status')
      .addSelect('b.capabilityKey', 'capability_key')
      .addSelect('b.capabilityVersion', 'capability_version')
      .addSelect('CAST(b.configuration AS TEXT)', 'configuration')
      .addSelect('CAST(b.ownerNodeId AS TEXT)', 'owner_node_id')

    const total = await where(repoOf(manager, DRIVER).createQueryBuilder(DRIVER_ALIAS)).getCount()
    const rows = await where(columns(repoOf(manager, DRIVER).createQueryBuilder(DRIVER_ALIAS)))
    let paged: SelectQueryBuilder<ObjectLiteral> = rows.orderBy('b.id', 'DESC')
    const { pageNo, pageSize } = normalizedPage(query)
    if (!UNLIMITED.has(pageSize)) {
      if (pageNo < 1) return { list: [], total: String(total) }
      paged = paged.limit(pageSize).offset((pageNo - 1) * pageSize)
    }
    const raw = await paged.getRawMany<BindingRow>()
    return {
      list: raw.map((row) => ({
        id: text(row.id),
        status: numberOr(row.status, 1),
        ...(nullText(row.capability_key) === null ? {} : { capabilityKey: nullText(row.capability_key)! }),
        ...(nullText(row.capability_version) === null ? {} : { capabilityVersion: nullText(row.capability_version)! }),
        configuration: jsonOf(row.configuration),
      })),
      total: String(total),
    }
  }

  async thingPage(query: BindingPageQuery, tenantId: number | null): Promise<BindingPage<ThingBinding>> {
    const manager = await this.db.manager()
    const where = (qb: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => {
      qb.where('t.deleted = :deleted', { deleted: 0 })
      if (tenantId !== null) qb.andWhere('t.tenantId = :tenantId', { tenantId })
      if (query.ownerNodeId) {
        qb.andWhere('CAST(t.ownerNodeId AS TEXT) = :ownerNodeId', {
          ownerNodeId: bindId(query.ownerNodeId) ?? query.ownerNodeId,
        })
      }
      return qb
    }
    const columns = (qb: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => qb
      .select([])
      .addSelect('CAST(t.id AS TEXT)', 'id')
      .addSelect('t.status', 'status')
      .addSelect('CAST(t.thingModelId AS TEXT)', 'thing_model_id')
      .addSelect('CAST(t.connectionBindingId AS TEXT)', 'connection_binding_id')
      .addSelect('t.capabilityKey', 'capability_key')
      .addSelect('t.capabilityVersion', 'capability_version')
      .addSelect('CAST(t.configuration AS TEXT)', 'configuration')

    const total = await where(repoOf(manager, THING).createQueryBuilder(THING_ALIAS)).getCount()
    const rows = await where(columns(repoOf(manager, THING).createQueryBuilder(THING_ALIAS)))
    let paged: SelectQueryBuilder<ObjectLiteral> = rows.orderBy('t.id', 'DESC')
    const { pageNo, pageSize } = normalizedPage(query)
    if (!UNLIMITED.has(pageSize)) {
      if (pageNo < 1) return { list: [], total: String(total) }
      paged = paged.limit(pageSize).offset((pageNo - 1) * pageSize)
    }
    const raw = await paged.getRawMany<BindingRow>()
    return {
      list: raw.map((row) => ({
        id: text(row.id),
        status: numberOr(row.status, 1),
        thingModelId: text(row.thing_model_id),
        ...(nullText(row.connection_binding_id) === null ? {} : { connectionBindingId: nullText(row.connection_binding_id)! }),
        ...(nullText(row.capability_key) === null ? {} : { capabilityKey: nullText(row.capability_key)! }),
        ...(nullText(row.capability_version) === null ? {} : { capabilityVersion: nullText(row.capability_version)! }),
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

interface BindingRow {
  readonly id: unknown
  readonly status: unknown
  readonly thing_model_id: unknown
  readonly connection_binding_id: unknown
  readonly capability_key: unknown
  readonly capability_version: unknown
  readonly configuration: unknown
  readonly owner_node_id: unknown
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
