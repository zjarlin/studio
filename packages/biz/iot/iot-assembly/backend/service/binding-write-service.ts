/**
 * 协议接入绑定的写侧：`POST /iot/{driver,thing}-binding/create`、`PUT .../update`、
 * `DELETE .../delete`。
 *
 * Kotlin 侧这两组是通用 `CrudController` + `PersistentCrudOperations`（Jimmer
 * `INSERT_ONLY` / `update` / `delete`），本服务只还原页面实际用到的字段口径：
 *
 * - ownerNodeId 是前端传来的设备/产品 id，原样落 `owner_node_id`；
 * - tenantId 取调用上下文，缺省为 NULL；deleted 固定 0，status 缺省 1；
 * - create_time / update_time 由服务端写入，configuration 存 JSON 文本；
 * - create 对已存在的唯一键（owner + capability / owner + model + capability）
 *   报业务错误，而不是静默覆盖，与 `INSERT_ONLY` 一致；
 * - delete 是逻辑删除（deleted=1），与 BaseDeleted 一致。
 *
 * 所有 id 以十进制字符串绑定（`bindId`），避免 sql.js 把雪花号舍成 double。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import type { LegacyManager as EntityManager } from '@zjarlin/ts-grm-ext'

const DRIVER = 'IotDriverBinding'
const THING = 'IotThingBinding'

export type BindingKind = 'connection' | 'thing'

export interface BindingWriteInput {
  readonly id?: string | null
  readonly status?: number | null
  readonly capabilityKey?: string | null
  readonly capabilityVersion?: string | null
  readonly ownerNodeId?: string | null
  readonly thingModelId?: string | null
  readonly connectionBindingId?: string | null
  readonly configuration?: unknown
}

export interface SavedId {
  readonly id: string
}

/** 写侧需要事务；只收窄到这两项，与 `AssemblyWriteDbConnection` 同口径。 */
export interface BindingWriteDbConnection extends Pick<LegacyDbConnection, 'manager' | 'transaction'> {}

/** 规范化后的行值：create 取 payload，update 缺字段时回落到库中现值。 */
/**
 * 写入行。
 *
 * 除两个 obligate 列之外，其余列在**只出现在某一种绑定**时才补：
 * `thingModelId` / `connectionBindingId` 只有 thing-binding 有。写成可选字段
 * （而不是 `string | null`）是为了让 SQL 的「未列出的列不动」语义显式 ——
 * 补充写入需要这些字段可赋值，所以不是 `readonly`。
 */
interface BindingValues {
  readonly ownerNodeId: string
  readonly capabilityKey: string | null
  readonly capabilityVersion: string | null
  readonly status: number
  readonly configuration: string
  thingModelId?: string
  connectionBindingId?: string | null
}

/** 只暴露给 Controller 的写端口；事务边界在本服务内。 */
@Single()
export class BindingWriteService {
  private readonly db: BindingWriteDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  async create(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<SavedId> {
    const entity = entityOf(kind)
    const values = this.valuesOf(kind, input, null)
    const now = currentTimestamp()
    const id = bindId(legacyIdGenerator.next()) ?? ''
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      await this.assertUnique(manager, kind, values, null)
      const fields: Record<string, unknown> = {
        tenantId,
        deleted: 0,
        status: values.status,
        ownerNodeId: values.ownerNodeId,
        capabilityKey: values.capabilityKey,
        capabilityVersion: values.capabilityVersion,
        configuration: values.configuration,
        createTime: now,
        updateTime: now,
      }
      if (kind === 'thing') {
        fields.thingModelId = values.thingModelId
        if (values.connectionBindingId !== null && values.connectionBindingId !== undefined) {
          fields.connectionBindingId = values.connectionBindingId
        }
      }
      await repoOf(manager, entity).insert({ id, ...fields })
    })
    return { id }
  }

  async update(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<void> {
    const entity = entityOf(kind)
    const id = requireId(input.id, 'id')
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const row = await findById(manager, kind, id)
      if (row === null) throw businessError(404, '绑定不存在')
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      const values = this.valuesOf(kind, input, row)
      await this.assertUnique(manager, kind, values, id)
      const fields: Record<string, unknown> = {
        status: values.status,
        ownerNodeId: values.ownerNodeId,
        capabilityKey: values.capabilityKey,
        capabilityVersion: values.capabilityVersion,
        configuration: values.configuration,
        updateTime: currentTimestamp(),
      }
      if (kind === 'thing') {
        fields.thingModelId = values.thingModelId
        fields.connectionBindingId = values.connectionBindingId ?? null
      }
      await repoOf(manager, entity)
        .createQueryBuilder()
        .update()
        .set(fields)
        .where('CAST(id AS TEXT) = :id', { id: bindId(id) ?? id })
        .execute()
    })
  }

  async delete(kind: BindingKind, id: string, tenantId: number | null): Promise<void> {
    const entity = entityOf(kind)
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const row = await findById(manager, kind, id)
      if (row === null) return
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      await repoOf(manager, entity)
        .createQueryBuilder()
        .update()
        .set({ deleted: 1, updateTime: currentTimestamp() })
        .where('CAST(id AS TEXT) = :id', { id: bindId(id) ?? id })
        .execute()
    })
  }

  private valuesOf(kind: BindingKind, input: BindingWriteInput, row: Row | null): BindingValues {
    const ownerNodeId = hasText(input.ownerNodeId)
      ? String(input.ownerNodeId)
      : (row === null ? null : textOrNull(row.owner_node_id))
    if (ownerNodeId === null) throw businessError(400, 'ownerNodeId 不能为空')
    const values: BindingValues = {
      ownerNodeId,
      capabilityKey: hasText(input.capabilityKey)
        ? String(input.capabilityKey)
        : (row === null ? null : nullText(row.capability_key)),
      capabilityVersion: hasText(input.capabilityVersion)
        ? String(input.capabilityVersion)
        : (row === null ? null : nullText(row.capability_version)),
      status: numberOr(input.status, row === null ? 1 : numberOr(row.status, 1)) ?? 1,
      configuration: hasText(input.configuration)
        ? jsonText(input.configuration)
        : (row === null ? '{}' : textOrNull(row.configuration) ?? '{}'),
    }
    if (kind === 'thing') {
      const model = hasText(input.thingModelId)
        ? String(input.thingModelId)
        : (row === null ? null : textOrNull(row.thing_model_id))
      if (model === null) throw businessError(400, 'thingModelId 不能为空')
      values.thingModelId = model
      values.connectionBindingId = hasText(input.connectionBindingId)
        ? String(input.connectionBindingId)
        : (row === null ? null : nullText(row.connection_binding_id))
    }
    return values
  }

  /**
   * Kotlin 唯一索引口径（迁移最终态）：
   * - driver: (owner_node_id, capability_key) WHERE deleted=0 AND capability_key IS NOT NULL
   * - thing:  (owner_node_id, thing_model_id, COALESCE(connection_binding_id,0),
   *            COALESCE(capability_key,'')) WHERE deleted=0
   */
  private async assertUnique(
    manager: EntityManager,
    kind: BindingKind,
    values: BindingValues,
    self: string | null,
  ): Promise<void> {
    const entity = entityOf(kind)
    const alias = kind === 'connection' ? 'b' : 't'
    const qb = repoOf(manager, entity)
      .createQueryBuilder(alias)
      .select([])
      .addSelect(`CAST(${alias}.id AS TEXT)`, 'id')
      .where(`${alias}.deleted = :notDeleted`, { notDeleted: 0 })
      .andWhere(`CAST(${alias}.ownerNodeId AS TEXT) = :owner`, { owner: values.ownerNodeId })
    if (kind === 'connection') {
      if (values.capabilityKey === null) return
      qb.andWhere(`${alias}.capabilityKey = :capability`, { capability: values.capabilityKey })
    } else {
      const connection = values.connectionBindingId ?? '0'
      qb.andWhere(`CAST(${alias}.thingModelId AS TEXT) = :model`, { model: values.thingModelId })
        .andWhere(`CAST(COALESCE(${alias}.connectionBindingId, 0) AS TEXT) = :connection`, { connection })
        .andWhere(`COALESCE(${alias}.capabilityKey, '') = :capability`, { capability: values.capabilityKey ?? '' })
    }
    const rows = await qb.getRawMany<{ id: unknown }>()
    if (rows.some((row) => textOrNull(row.id) !== self)) throw businessError(400, '绑定已存在')
  }
}

function entityOf(kind: BindingKind): string {
  return kind === 'connection' ? DRIVER : THING
}

/** 两类表的列不同：thing 才查 thing_model_id / connection_binding_id。 */
async function findById(manager: EntityManager, kind: BindingKind, id: string): Promise<Row | null> {
  const entity = entityOf(kind)
  const alias = kind === 'connection' ? 'b' : 't'
  const qb = repoOf(manager, entity)
    .createQueryBuilder(alias)
    .select([])
    .addSelect(`CAST(${alias}.id AS TEXT)`, 'id')
    .addSelect(`${alias}.tenantId`, 'tenant_id')
    .addSelect(`${alias}.status`, 'status')
    .addSelect(`${alias}.ownerNodeId`, 'owner_node_id')
    .addSelect(`${alias}.capabilityKey`, 'capability_key')
    .addSelect(`${alias}.capabilityVersion`, 'capability_version')
    .addSelect(`CAST(${alias}.configuration AS TEXT)`, 'configuration')
  if (kind === 'thing') {
    qb.addSelect(`CAST(${alias}.thingModelId AS TEXT)`, 'thing_model_id')
      .addSelect(`CAST(${alias}.connectionBindingId AS TEXT)`, 'connection_binding_id')
  }
  const row = await qb
    .where(`CAST(${alias}.id AS TEXT) = :id`, { id: bindId(id) ?? id })
    .getRawOne<Row>()
  return row === undefined ? null : row
}

function visible(row: Row, tenantId: number | null): boolean {
  if (tenantId === null) return true
  const owner = numberOr(row.tenant_id, null)
  return owner === null || owner === tenantId
}

interface Row {
  readonly [key: string]: unknown
}

function requireId(value: string | null | undefined, field: string): string {
  if (!hasText(value)) throw businessError(400, `${field}不能为空`)
  return String(value)
}

/** payload 字段只要有值就用（数字 0 / 对象也算有值），null/undefined/空串视为未提供。 */
function hasText(value: unknown): boolean {
  return value !== null && value !== undefined && !(typeof value === 'string' && value.trim().length === 0)
}

function nullText(value: unknown): string | null {
  return typeof value === 'string'
    ? (value.trim().length === 0 ? null : value)
    : (value === null || value === undefined ? null : String(value))
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function numberOr(value: unknown, fallback: number | null): number | null {
  if (value === null || value === undefined) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function jsonText(value: unknown): string {
  if (value === null || value === undefined) return '{}'
  if (typeof value === 'string') return value.trim().length === 0 ? '{}' : value
  return JSON.stringify(value)
}
