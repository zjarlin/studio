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

  /**
   * `PUT /iot/{driver,thing}-binding/update`：回**受影响行数**（`1` 或 `0`）。
   *
   * ## 行不在时回 `0`，不是 404
   *
   * 真库实测（`:48098`，body 带齐 `ownerNodeId` / `capabilityKey` /
   * `capabilityVersion` / `configuration` / `status`，三种库状态各一次）：
   *
   * | 库里的那一行 | JVM |
   * | --- | --- |
   * | 活行 | `200 {"data":1}` |
   * | 不存在 | `200 {"data":0}` |
   * | 已逻辑删除 | `200 {"data":0}` |
   *
   * 修前这里抛 `404 绑定不存在` —— 那是照着 REST 的直觉写的，而 Kotlin 走的是
   * `PersistentCrudOperations.update()`：它把「没命中」当**正常结果**回给调用方，
   * 于是 `affected` 是 0。前端据此判「这一行还在不在」，两者在最常见的一格
   * （刚被别人删掉、我又点了保存）给出不同的东西。
   *
   * ## 租户不符仍然 403
   *
   * 那一档是**鉴权层**判的（`403 您无权访问该租户的数据`），发生在 `update` 之前，
   * 与「行不在」是两回事。实测用 `tenant-id: 3000` 改 2002 的行得到 403。
   *
   * ## 为什么不直接用 `updatesIn().where({id}).set(...)` 的返回值
   *
   * 因为 `valuesOf(kind, input, row)` 的语义是「没提交的列沿用库里现值」，它**需要**
   * 那一行；而「已删行当不存在」这条也要靠 `findById` 的 `deleted = 0` 才成立。
   * 所以仍然是「先查、再写」两步 —— 只是查不到时不再抛，而是回 0。
   */
  async update(kind: BindingKind, input: BindingWriteInput, tenantId: number | null): Promise<number> {
    const entity = entityOf(kind)
    const id = requireId(input.id, 'id')
    return await this.db.transaction(async (session) => {
      const row = await findById(this.db, session, kind, id)
      // 行不在（含已删）⇒ 0，与 JVM 同形。早退而不是继续拼语句：`valuesOf()` 在
      // `row === null` 时仍会走「create 那套默认值」，拼出来的 UPDATE 会命中 0 行
      // （`deleted = 0` 挡着），回包一样是 0，但白跑一条语句。
      if (row === null) return 0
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
      return await this.db.updatesIn(session, entity)
        .where({ id, deleted: 0 })
        .set(fields)
    })
  }

  /**
   * `DELETE /iot/{driver,thing}-binding/delete`：逻辑删，回**有没有删到一行**。
   *
   * JVM 实测（`:48098`）：
   *
   * ```
   * 存在   → 200 {"data":true}
   * 不存在 → 200 {"data":false}
   * 已删过 → 200 {"data":false}
   * ```
   *
   * 修前 TS 回 `{"data":null}` —— 三条都是 `null`，于是「删掉了」与「本来就没有」
   * 在回包上完全同形。`findById()` 补上 `deleted = 0` 之后，已删行会走 `row === null`
   * 那条早退，于是「已删过」自然回 `false`。
   *
   * 不回 404：Kotlin 的这条端点对不存在的 id **不抛**（返回 `false`），与
   * `driver-binding/update` 的 404 是两种处置 —— 删一个已经不在的东西是幂等操作。
   */
  async delete(kind: BindingKind, id: string, tenantId: number | null): Promise<boolean> {
    const entity = entityOf(kind)
    return await this.db.transaction(async (session) => {
      const row = await findById(this.db, session, kind, id)
      if (row === null) return false
      if (!visible(row, tenantId)) throw businessError(403, '绑定不属于当前租户')
      const removed = await this.db.updatesIn(session, entity)
        .where({ id, deleted: 0 })
        .set({ deleted: 1, updateTime: currentTimestamp() })
      return removed > 0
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
 *
 * ## `deleted = 0` 是**必须**的：否则 `update` 会写到一行读不出来的数据上
 *
 * 真库实测（`:48098` 对 `:48201`，同一条 `iot_driver_binding` 行）：
 *
 * ```
 * DELETE /iot/driver-binding/delete?id=R     两侧都让 deleted = 1
 * PUT    /iot/driver-binding/update {id:R, capabilityVersion:'ZZZ9'}
 *   JVM : 500（UnloadedException：读那行时被 @LogicalDeleted 挡掉，属性没有值）
 *         库里 capability_version 仍是原值
 *   TS  : 200 {"data":null}，库里 capability_version 变成了 ZZZ9  ← 修前
 * ```
 *
 * Jimmer 的 `@LogicalDeleted` 给**每一条实体读**（含 `update` 的预查）自动补
 * 「未删除」谓词。少了这一条，已删行会被当成「行存在」→ 校验通过 → 写进去；
 * 而所有读路径都看不到它。症状是「改成功了，但列表里没有那一行」。
 *
 * 补上之后已删行一律当「不存在」。注意 JVM 上面那格的 500 是**请求体不全**造出来的
 * （只给了 `capabilityVersion`，业务校验读 `capabilityKey` 时撞上 `UnloadedException`），
 * 与「已删行」无关 —— 请求体带齐时它回 `200 {"data":0}`。
 *
 * 所以修好之后的可观测判据是**库没被改**，而不是「回包是错误」：`update()` 在
 * `row === null` 时回 0，与 JVM 的 `data: 0` 逐字相同。
 *
 * 同一个判据在 `delete()` 上体现为「第二次删什么也不做」：那里也是靠这一行
 * 返回 `null` 才早退的。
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
    filters: [
      { kind: 'equals', property: 'id', value: bindId(id) ?? id },
      { kind: 'equals', property: 'deleted', value: 0 },
    ],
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
