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
 * 写走 `saveNamedOnSession()`（按模型元数据反查表/列/主键），事务内读走
 * `queriesIn()`（同一条连接，能看到本事务尚未提交的写）。属性名是驼峰，
 * 编号列由描述符自动 cast 成文本；`COALESCE(...)` 那两条唯一键判据在 JS 里
 * 对候选行判定，不把表达式拼进 SQL。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveNamedOnSession, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'

const DRIVER = 'IotDriverBinding'
const THING = 'IotThingBinding'
const COMMON_PROPERTIES = [
  'id', 'tenantId', 'status', 'ownerNodeId', 'capabilityKey', 'capabilityVersion', 'configuration',
] as const
const DRIVER_PROPERTIES = COMMON_PROPERTIES
const THING_PROPERTIES = [...COMMON_PROPERTIES, 'thingModelId', 'connectionBindingId'] as const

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

/** 写侧需要事务内读写；不给池上 `queries()`，避免有人绕过事务边界。 */
export interface BindingWriteDbConnection extends Pick<
  Db, 'connection' | 'modelNamed' | 'transaction' | 'queriesIn'
> {}

/** 写入行。只有 thing-binding 带 `thingModelId` / `connectionBindingId`。 */
interface BindingValues {
  readonly ownerNodeId: string
  readonly capabilityKey: string | null
  readonly capabilityVersion: string | null
  readonly status: number
  readonly configuration: string
  thingModelId?: string
  connectionBindingId?: string | null
}

interface Row {
  readonly id: unknown
  readonly tenantId: unknown
  readonly status: unknown
  readonly ownerNodeId: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
  readonly thingModelId?: unknown
  readonly connectionBindingId?: unknown
}

/** 只暴露给 Controller 的写端口；事务边界在本服务内。 */
@Single()
export class BindingWriteService {
  constructor(@inject(GRM_DB) private readonly db: BindingWriteDbConnection) {}

  async create(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<SavedId> {
    const entity = entityOf(kind)
    const values = this.valuesOf(kind, input, null)
    const now = currentTimestamp()
    const id = legacyIdGenerator.next()
    await this.db.transaction(async (session) => {
      await this.assertUnique(session, kind, values, null)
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
      await saveNamedOnSession(this.db, session)(entity, { id, ...fields }, { root: 'INSERT' })
    })
    return { id }
  }

  async update(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<void> {
    const entity = entityOf(kind)
    const id = requireId(input.id, 'id')
    await this.db.transaction(async (session) => {
      const row = await findById(this.db, session, kind, id)
      if (row === null) throw businessError(404, '绑定不存在')
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      const values = this.valuesOf(kind, input, row)
      await this.assertUnique(session, kind, values, id)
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
      await saveNamedOnSession(this.db, session)(entity, { id, ...fields }, { root: 'UPDATE' })
    })
  }

  async delete(kind: BindingKind, id: string, tenantId: number | null): Promise<void> {
    const entity = entityOf(kind)
    await this.db.transaction(async (session) => {
      const row = await findById(this.db, session, kind, id)
      if (row === null) return
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      await saveNamedOnSession(this.db, session)(entity, {
        id, deleted: 1, updateTime: currentTimestamp(),
      }, { root: 'UPDATE' })
    })
  }

  private valuesOf(kind: BindingKind, input: BindingWriteInput, row: Row | null): BindingValues {
    const ownerNodeId = hasText(input.ownerNodeId)
      ? String(input.ownerNodeId)
      : (row === null ? null : textOrNull(row.ownerNodeId))
    if (ownerNodeId === null) throw businessError(400, 'ownerNodeId 不能为空')
    const values: BindingValues = {
      ownerNodeId,
      capabilityKey: hasText(input.capabilityKey)
        ? String(input.capabilityKey)
        : (row === null ? null : nullText(row.capabilityKey)),
      capabilityVersion: hasText(input.capabilityVersion)
        ? String(input.capabilityVersion)
        : (row === null ? null : nullText(row.capabilityVersion)),
      status: numberOr(input.status, row === null ? 1 : numberOr(row.status, 1)) ?? 1,
      configuration: hasText(input.configuration)
        ? jsonText(input.configuration)
        : (row === null ? '{}' : textOrNull(row.configuration) ?? '{}'),
    }
    if (kind === 'thing') {
      const model = hasText(input.thingModelId)
        ? String(input.thingModelId)
        : (row === null ? null : textOrNull(row.thingModelId))
      if (model === null) throw businessError(400, 'thingModelId 不能为空')
      values.thingModelId = model
      values.connectionBindingId = hasText(input.connectionBindingId)
        ? String(input.connectionBindingId)
        : (row === null ? null : nullText(row.connectionBindingId))
    }
    return values
  }

  /**
   * Kotlin 唯一索引口径（迁移最终态）：
   * - driver: (owner_node_id, capability_key) WHERE deleted=0 AND capability_key IS NOT NULL
   * - thing:  (owner_node_id, thing_model_id, COALESCE(connection_binding_id,0),
   *            COALESCE(capability_key,'')) WHERE deleted=0
   *
   * `COALESCE` 两列用候选行的属性值在 JS 里归一，既不拼 SQL 表达式，也不会把
   * `NULL` 与 `0`/`''` 的等价关系漏掉。
   */
  private async assertUnique(
    session: OrmSession,
    kind: BindingKind,
    values: BindingValues,
    self: string | null,
  ): Promise<void> {
    const entity = entityOf(kind)
    const properties = kind === 'connection' ? DRIVER_PROPERTIES : THING_PROPERTIES
    const filters = [
      { kind: 'equals' as const, property: 'deleted', value: 0 },
      { kind: 'equals' as const, property: 'ownerNodeId', value: values.ownerNodeId },
      ...(kind === 'thing'
        ? [{ kind: 'equals' as const, property: 'thingModelId', value: values.thingModelId }]
        : []),
    ]
    const rows = await this.db.queriesIn<Row>(session, entity, properties).list({ filters })
    const duplicate = rows.some((row) => {
      if (textOrNull(row.id) === self) return false
      if (kind === 'connection') {
        return values.capabilityKey !== null && nullText(row.capabilityKey) === values.capabilityKey
      }
      const connection = row.connectionBindingId === null || row.connectionBindingId === undefined
        ? '0'
        : String(row.connectionBindingId)
      const capability = row.capabilityKey === null || row.capabilityKey === undefined
        ? ''
        : String(row.capabilityKey)
      return connection === (values.connectionBindingId ?? '0')
        && capability === (values.capabilityKey ?? '')
    })
    if (duplicate) throw businessError(400, '绑定已存在')
  }
}

function entityOf(kind: BindingKind): string {
  return kind === 'connection' ? DRIVER : THING
}

/** 事务内按主键取一行；投影只取回显与唯一键判定需要的列。 */
async function findById(
  db: BindingWriteDbConnection,
  session: OrmSession,
  kind: BindingKind,
  id: string,
): Promise<Row | null> {
  const properties = kind === 'connection' ? DRIVER_PROPERTIES : THING_PROPERTIES
  const rows = await db.queriesIn<Row>(session, entityOf(kind), properties).list({
    filters: [{ kind: 'equals', property: 'id', value: id }],
  })
  return rows[0] ?? null
}

function visible(row: Row, tenantId: number | null): boolean {
  if (tenantId === null) return true
  const owner = numberOr(row.tenantId, null)
  return owner === null || owner === tenantId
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
