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
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type FieldFilter, type OrmSession } from '@zjarlin/grm-db/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'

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

/**
 * 写侧要的连接面。
 *
 * 读走 `queriesIn()`（谓词读端口 + {@link FieldFilter}），写走 `insertsIn` / `updatesIn`：
 * 三条都是按描述符的端口，调用点只写属性名（驼峰），列名与 `bigint` 的
 * `cast(… as text)` 由命名策略与投影端口给。
 */
export interface BindingWriteDbConnection
  extends Pick<Db, 'transaction' | 'queriesIn' | 'insertsIn' | 'updatesIn'> {}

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
    this.db = connection
  }

  async create(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<SavedId> {
    const entity = entityOf(kind)
    const values = this.valuesOf(kind, input, null)
    const now = currentTimestamp()
    const id = bindId(legacyIdGenerator.next()) ?? ''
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
      await this.db.insertsIn(session, entity).values({ id, ...fields })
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
      await this.db.updatesIn(session, entity).where({ id }).set(fields)
    })
  }

  async delete(kind: BindingKind, id: string, tenantId: number | null): Promise<void> {
    const entity = entityOf(kind)
    await this.db.transaction(async (session) => {
      const row = await findById(this.db, session, kind, id)
      if (row === null) return
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      await this.db.updatesIn(session, entity).where({ id }).set({ deleted: 1, updateTime: currentTimestamp() })
    })
  }

  private valuesOf(kind: BindingKind, input: BindingWriteInput, row: Row | null): BindingValues {
    // 行字段一律是**模型属性名**（驼峰）：`findById()` 的投影按属性名回键，
    // 不再出现 `owner_node_id` 这类列名（列名由描述符给）。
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
        : (row === null ? '{}' : jsonTextOfColumn(row.configuration)),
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
   */
  private async assertUnique(
    session: OrmSession,
    kind: BindingKind,
    values: BindingValues,
    self: string | null,
  ): Promise<void> {
    const entity = entityOf(kind)
    // driver 侧 `capability_key IS NULL` 直接放行（部分唯一索引带 `capability_key IS NOT NULL`）。
    if (kind === 'connection' && values.capabilityKey === null) return

    // 同属主、未删除的行。原 SQL 里那两处 `COALESCE(...)` 表达不了：
    //
    // - `CAST(COALESCE(connection_binding_id, 0) AS TEXT) = ?` —— 「NULL 当成 0」；
    // - `COALESCE(capability_key, '') = ?` —— 「NULL 当成空串」。
    //
    // `FieldFilter` 没有 COALESCE，而一条 `equals: null` 只会渲染成 `= NULL`
    // （恒不命中，静默放过重复）。所以取出同属主的候选行再在 JS 里按同一语义比 ——
    // 候选集是「一个 owner 下的绑定」，量级是个位数，代价可忽略。
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'deleted', value: 0 },
      { kind: 'equals', property: 'ownerNodeId', value: values.ownerNodeId },
    ]
    if (kind === 'connection') {
      // 等值条件能在库里先筛掉一大批，JS 侧只判 `id !== self`。
      filters.push({ kind: 'equals', property: 'capabilityKey', value: values.capabilityKey })
    }
    const rows = await this.db.queriesIn<Row>(session, entity, kind === 'connection'
      ? ['id']
      : ['id', 'thingModelId', 'connectionBindingId', 'capabilityKey']).list({ filters })

    const duplicate = rows.some((row) => {
      if (textOrNull(row.id) === self) return false
      if (kind === 'connection') return true
      return textOrNull(row.thingModelId) === values.thingModelId
        && (textOrNull(row.connectionBindingId) ?? '0') === (values.connectionBindingId ?? '0')
        && (textOrNull(row.capabilityKey) ?? '') === (values.capabilityKey ?? '')
    })
    if (duplicate) throw businessError(400, '绑定已存在')
  }
}

function entityOf(kind: BindingKind): string {
  return kind === 'connection' ? DRIVER : THING
}

/**
 * 按主键取一行（两类表的列不同：thing 才读 `thingModelId` / `connectionBindingId`）。
 *
 * 键一律是模型属性名：`id` / `thingModelId` / `connectionBindingId` 都是 `bigint`，
 * 读端口按描述符自动 `cast(… as text)`，所以行里拿到的是精确编号文本。
 */
async function findById(
  db: Pick<Db, 'queriesIn'>,
  session: OrmSession,
  kind: BindingKind,
  id: string,
): Promise<Row | null> {
  const entity = entityOf(kind)
  const properties = kind === 'connection'
    ? ['id', 'tenantId', 'status', 'ownerNodeId', 'capabilityKey', 'capabilityVersion', 'configuration']
    : [
      'id', 'tenantId', 'status', 'ownerNodeId', 'capabilityKey', 'capabilityVersion', 'configuration',
      'thingModelId', 'connectionBindingId',
    ]
  const rows = await db.queriesIn<Row>(session, entity, properties).list({
    filters: [{ kind: 'equals', property: 'id', value: bindId(id) ?? id }],
  })
  return rows[0] ?? null
}

function visible(row: Row, tenantId: number | null): boolean {
  if (tenantId === null) return true
  const owner = numberOr(row.tenantId, null)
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

/**
 * 库里读回的 `configuration` 列 → 可以再写回去的 JSON **原文**。
 *
 * ## 为什么不能直接 `textOrNull()`（实测缺陷）
 *
 * `configuration` 在真库上是 `jsonb`。`pg` 驱动把 `jsonb` 解析成 **JS 值**，
 * 而 sql.js 那侧这一列是 TEXT、交回原文 —— 两种形态必须分开处置。
 *
 * 改前 `textOrNull(row.configuration)` 对 JS 对象走 `String(value)`：
 *
 * ```
 * POST /iot/thing-binding/create {"ownerNodeId":…}     → 200
 * PUT  /iot/thing-binding/update {"id":…,"ownerNodeId":…} → 500
 * ```
 *
 * 因为 update 的语义是「没提交的列沿用库里现值」，于是它把 `String({})` 的
 * 结果 —— 字面量 `"[object Object]"` —— 写回了一个 `jsonb` 列：
 *
 * ```
 * error: invalid input syntax for type json
 *   detail: "Token \"object\" is invalid."
 *   where: "JSON data, line 1: [object..."
 *   code: "22P02"
 * ```
 *
 * 两条绑定表在 PG 上都中招（`iot_driver_binding` / `iot_thing_binding`），
 * 而 sql.js 上一路绿：那一列是 TEXT，写回 `[object Object]` 不报错，
 * 只是**静默把配置写坏了** —— 比 500 更难查。
 *
 * ## 判据
 *
 * | 库里读回 | 写回去 |
 * | --- | --- |
 * | `undefined` / `null` | `'{}'`（列 NOT NULL，`{}` 是唯一安全默认值） |
 * | 字符串（sql.js 的 TEXT） | 原样；空白串按 `'{}'` |
 * | 其它 JS 值（PG 解析好的对象 / 数组 / 标量） | `JSON.stringify()` |
 */
function jsonTextOfColumn(value: unknown): string {
  if (value === null || value === undefined) return '{}'
  if (typeof value === 'string') return value.trim().length === 0 ? '{}' : value
  return JSON.stringify(value)
}
