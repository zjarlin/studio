/**
 * 「产品与设备」写侧：`create` / `update` / `delete` / `delete-list`（四个实体），
 * 分类的 `change-parent` / `move`。`/assembly/apply-product` 属装配域，已由
 * iot-assembly 的 `AssemblyWriteService` 实现（复制产品模板 + 设备装配乐观锁）。
 *
 * 与读侧共用一条 `GRM_DB` 服务，但写侧按端点声明自己需要的端口：
 *
 * | 端口 | 用来做什么 |
 * | --- | --- |
 * | `saveNamedOnSession()` | 单主键表的 INSERT / UPDATE（按模型名解析写入计划） |
 * | `deletesIn()` | 按**描述符**删表；复合主键的 `DeviceCategoryMapping` 建不出模型 |
 * | `insertsIn()` | 复合主键中间表的批量插入 |
 * | `queriesIn()` | 事务内读 `base_node_relation`（`graph_id IS NULL` 谓词） |
 *
 * ## 契约字段白名单
 *
 * 前端表单只提交界面里有的字段（`ProductForm` / `DeviceForm` / `CategoryForm` 的白名单），
 * 这里按 `R__lowcode_runtime_contract_lib_biz_iot.sql` 的 `createWritable` 再收一遍，
 * 两处不一致时以契约为准：
 *
 * - 产品：`name` / `description` / `remark` / `icon` / `image` / `model` / `productKey` / `categoryId`
 * - 设备：`name` / `status` / `address` / `deviceKey` / `image` / `industryType` /
 *   `installDate` / `keepaliveTime` / `latitude` / `longitude` / `serialNumber` / `videoUrl` / `categoryIds`
 * - 分类：`name` / `sort`（仅产品分类）；`productId` 在契约里 `createWritable=false`，
 *   设备的产品归属走 `apply-product`，不在 `create` 里写。
 *
 * `nodeType` / `namespace` / `deleted` / `createTime` 这些是系统列，不接受客户端值。
 *
 * ## 树操作
 *
 * 分类没有 `parent_id` 列：`change-parent` 与 `move`（`inner`）都只改
 * `base_node_relation` 的 `contains` 边 —— 删掉子节点的旧入边、插入新边。
 * 与 Kotlin `PersistentGraphOperations.changeParentInternal()` 一致。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveNamedOnSession, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import {
  currentTimestamp,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import type {
  TreeMoveInput,
  TreeParentInput,
} from '../model/asset-model.ts'

const PRODUCT_ENTITY = 'IotProduct'
const DEVICE_ENTITY = 'IotDevice'
const PRODUCT_CATEGORY_ENTITY = 'IotProductCategory'
const DEVICE_CATEGORY_ENTITY = 'IotDeviceCategory'
const RELATION_ENTITY = 'BaseNodeRelation'
const DEVICE_CATEGORY_MAPPING_ENTITY = 'DeviceCategoryMapping'

/**
 * 写侧需要的连接面。
 *
 * 比读侧多 `connection` / `modelNamed` / `transaction` / `deletesIn` / `insertsIn` /
 * `queriesIn`：前两项是 `saveNamedOnSession()` 的输入，后四项是每一步写要落到的端口。
 * 不放 `writes()` —— 本包每一条写都得能说清是哪一个端点的哪一步。
 */
export type AssetWriteDbConnection = Pick<
  Db,
  'connection' | 'modelNamed' | 'transaction' | 'queriesIn' | 'deletesIn' | 'insertsIn'
>

/** `node_type` / `namespace` 的默认值（`V20260824_171300` + `V20260826_091600` 种子）。 */
const PRODUCT_NODE_TYPE = 'PRODUCT'
const DEVICE_NODE_TYPE = 'DEVICE'
const PRODUCT_CATEGORY_NODE_TYPE = 'PRODUCT_CATEGORY'
const DEVICE_CATEGORY_NODE_TYPE = 'DEVICE_CATEGORY'
const DEFAULT_NAMESPACE = 'iot'

/**
 * 产品写侧白名单（标量列，属性名）。
 *
 * `remark` 只存在于 `ProductView` 契约，`iot_product` 没有这一列；`saveNamedOnSession`
 * 会拒绝计划外的键，留在这里会让产品 create/update 报 500。
 */
const PRODUCT_TEXT_FIELDS = ['name', 'description', 'icon', 'image', 'model', 'productKey'] as const
const PRODUCT_LONG_FIELDS = ['categoryId'] as const

/** 设备写侧白名单。 */
const DEVICE_TEXT_FIELDS = [
  'name', 'deviceKey', 'serialNumber', 'industryType', 'address', 'image',
  'videoUrl', 'deviceStatus',
] as const
const DEVICE_INT_FIELDS = ['status', 'keepaliveTime'] as const
const DEVICE_NUMBER_FIELDS = ['latitude', 'longitude', 'ratedCurrent', 'topologyLimitCurrent'] as const

/** 分类写侧白名单。 */
const CATEGORY_TEXT_FIELDS = ['name', 'namespace'] as const

/** `queriesIn()` 的 `where` 构造器收的是弱类型 table，这里声明实际用到的列。 */
interface RelationTable {
  readonly graphId: { isNull(): unknown }
}

@Single()
export class AssetWriteService {
  constructor(@inject(GRM_DB) private readonly db: AssetWriteDbConnection) {}

  // ---------------------------------------------------------------- 产品

  async createProduct(
    body: Readonly<Record<string, unknown>>,
    tenantId: number | null = null,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const now = currentTimestamp()
    const values = productValues(body)
    await this.db.transaction(async (session) => {
      const write = saveNamedOnSession(this.db, session)
      await write(PRODUCT_ENTITY, {
        id,
        createTime: now,
        updateTime: now,
        deleted: 0,
        nodeType: PRODUCT_NODE_TYPE,
        namespace: DEFAULT_NAMESPACE,
        // 写侧同样对齐 Kotlin `BaseTenant`：新行归属当前访问租户，否则读侧的
        // `tenant_id = visitTenantId` 会让刚建的产品立刻从列表里消失。
        tenantId,
        ...values,
        // 契约 `state` createWritable=false；默认 0（未发布），忽略客户端值。
        state: 0,
      }, { root: 'INSERT' })
    })
    return { id }
  }

  async updateProduct(body: Readonly<Record<string, unknown>>): Promise<number> {
    const id = requireId(body)
    const patch: Record<string, unknown> = {
      updateTime: currentTimestamp(),
      ...productValues(body),
    }
    return await this.db.transaction(async (session) => {
      const result = await saveNamedOnSession(this.db, session)(PRODUCT_ENTITY, { id, ...patch }, { root: 'UPDATE' })
      return result.affected.$total
    })
  }

  async deleteProducts(ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      // 产品作为边的目标节点（device → product）。DELETE 条件写属性名，
      // 列名由描述符给 —— 两种方言都不用手写 `to_node_id`。
      await this.db.deletesIn(session, RELATION_ENTITY).whereIn('toNodeId', ids, { relation: 'PRODUCT' })
      const removed = await this.db.deletesIn(session, PRODUCT_ENTITY).whereIn('id', ids)
      return removed > 0
    })
  }

  // ---------------------------------------------------------------- 设备

  async createDevice(
    body: Readonly<Record<string, unknown>>,
    tenantId: number | null = null,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const categoryIds = body.categoryIds
    const values = deviceValues(body)
    const now = currentTimestamp()
    await this.db.transaction(async (session) => {
      await saveNamedOnSession(this.db, session)(DEVICE_ENTITY, {
        id,
        createTime: now,
        updateTime: now,
        deleted: 0,
        nodeType: DEVICE_NODE_TYPE,
        namespace: DEFAULT_NAMESPACE,
        tenantId,
        // `status` 契约 required=true，前端默认 1；没给时按 0（停用）落。
        status: 0,
        ...values,
      }, { root: 'INSERT' })
      await this.replaceDeviceCategories(session, id, categoryIds)
    })
    return { id }
  }

  async updateDevice(body: Readonly<Record<string, unknown>>): Promise<number> {
    const id = requireId(body)
    const patch: Record<string, unknown> = {
      updateTime: currentTimestamp(),
      ...deviceValues(body),
    }
    return await this.db.transaction(async (session) => {
      const result = await saveNamedOnSession(this.db, session)(DEVICE_ENTITY, { id, ...patch }, { root: 'UPDATE' })
      const affected = result.affected.$total
      // 只有显式提交 categoryIds 才改关联（update 表单总是提交，包括空数组）。
      if (Object.hasOwn(body, 'categoryIds')) {
        await this.replaceDeviceCategories(session, id, body.categoryIds)
      }
      return affected
    })
  }

  async deleteDevices(ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      await this.db.deletesIn(session, DEVICE_CATEGORY_MAPPING_ENTITY).whereIn('deviceId', ids)
      await this.db.deletesIn(session, RELATION_ENTITY).whereIn('fromNodeId', ids, { relation: 'PRODUCT' })
      const removed = await this.db.deletesIn(session, DEVICE_ENTITY).whereIn('id', ids)
      return removed > 0
    })
  }

  /** 重建 `device_category_mapping`：先删旧关联，再按提交的 id 插新行。 */
  private async replaceDeviceCategories(
    session: OrmSession,
    deviceId: string,
    raw: unknown,
  ): Promise<void> {
    await this.db.deletesIn(session, DEVICE_CATEGORY_MAPPING_ENTITY).where({ deviceId })
    const ids = Array.isArray(raw) ? raw : []
    const rows = ids
      .map((value) => typeof value === 'string' || typeof value === 'number' ? String(value) : null)
      .filter((id): id is string => id !== null && id.length > 0)
      .map((categoryId) => ({ deviceId, categoryId }))
    // 复合主键表建不出模型：走按描述符的插入端口，空集合不发语句。
    if (rows.length > 0) {
      await this.db.insertsIn(session, DEVICE_CATEGORY_MAPPING_ENTITY).values(rows)
    }
  }

  // ---------------------------------------------------------------- 分类

  async createCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const values: Record<string, unknown> = {
      id,
      namespace: DEFAULT_NAMESPACE,
      nodeType: kind === 'product' ? PRODUCT_CATEGORY_NODE_TYPE : DEVICE_CATEGORY_NODE_TYPE,
    }
    for (const field of CATEGORY_TEXT_FIELDS) {
      const value = legacyBodyText(body, field)
      if (value !== undefined) values[field] = value
    }
    if (kind === 'product') {
      const sort = legacyBodyInt(body, 'sort')
      if (sort !== undefined) values.sort = sort
    }
    await this.db.transaction(async (session) => {
      await saveNamedOnSession(this.db, session)(categoryEntity(kind), values, { root: 'INSERT' })
    })
    return { id }
  }

  async updateCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const id = requireId(body)
    const patch: Record<string, unknown> = {}
    for (const field of CATEGORY_TEXT_FIELDS) {
      const value = legacyBodyText(body, field)
      if (value !== undefined) patch[field] = value
    }
    if (kind === 'product') {
      const sort = legacyBodyInt(body, 'sort')
      if (sort !== undefined) patch.sort = sort
    }
    if (Object.keys(patch).length === 0) return 0
    return await this.db.transaction(async (session) => {
      const result = await saveNamedOnSession(this.db, session)(
        categoryEntity(kind), { id, ...patch }, { root: 'UPDATE' },
      )
      return result.affected.$total
    })
  }

  async deleteCategories(kind: 'product' | 'device', ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      // 连带清掉这些节点参与的所有 contains 边（作为父或作为子）。
      // 旧实现是 `(from IN (…) OR to IN (…))`；`DeletePort` 只收 AND 组合，
      // 拆成两次删除后语义相同（两次的受影响行数不需要回传）。
      await this.db.deletesIn(session, RELATION_ENTITY).whereIn('fromNodeId', ids, { relation: 'contains' })
      await this.db.deletesIn(session, RELATION_ENTITY).whereIn('toNodeId', ids, { relation: 'contains' })
      if (kind === 'device') {
        await this.db.deletesIn(session, DEVICE_CATEGORY_MAPPING_ENTITY).whereIn('categoryId', ids)
      }
      const removed = await this.db.deletesIn(session, categoryEntity(kind)).whereIn('id', ids)
      return removed > 0
    })
  }

  /** `PUT /iot/{product,device}-category/change-parent`。 */
  async changeParent(kind: 'product' | 'device', input: TreeParentInput): Promise<boolean> {
    await this.db.transaction(async (session) => {
      await this.relocateNode(session, input.nodeId, input.parentId ?? null)
    })
    return true
  }

  /** `PUT /iot/{product,device}-category/move`。UI 只发 `inner`，等价于改父级。 */
  async move(kind: 'product' | 'device', input: TreeMoveInput): Promise<boolean> {
    await this.db.transaction(async (session) => {
      if (input.dropType === 'inner') {
        await this.relocateNode(session, input.sourceId, input.targetId)
        return
      }
      // before / after：落到目标的同一父级下（与 Kotlin reorder 同级插入的语义接近，
      // 但不改 sort —— 前端 UI 显式拦截了这两个值，这条分支只为直接调接口兜底）。
      const parentId = await this.parentOf(session, input.targetId)
      await this.relocateNode(session, input.sourceId, parentId)
    })
    return true
  }

  /**
   * 删掉节点的旧 contains 入边，按新父级插一条；`null` 父级 = 挂到根。
   *
   * 旧入边的判定带 `graph_id IS NULL`，而 `DeletePort` 只支持等值 + IN，
   * 所以先用事务内的谓词端口查出这批边的 id，再按 id 删 —— 条件仍写属性名，
   * `from/to` 与排序都交给描述符，业务里不出现一个字面量列名。
   */
  private async relocateNode(
    session: OrmSession,
    nodeId: string,
    parentId: string | null,
  ): Promise<void> {
    if (parentId === nodeId) {
      throw platformError('validation', '不能把节点挂到自己下面')
    }
    const edges = await this.db.queriesIn<{ readonly id: unknown }>(session, RELATION_ENTITY, ['id']).list({
      filters: [
        { kind: 'equals', property: 'relation', value: 'contains' },
        { kind: 'equals', property: 'toNodeId', value: nodeId },
      ],
      where: (table) => (table as unknown as RelationTable).graphId.isNull() as never,
    })
    const edgeIds = edges.map((row) => String(row.id))
    if (edgeIds.length > 0) {
      await this.db.deletesIn(session, RELATION_ENTITY).whereIn('id', edgeIds)
    }
    if (parentId === null) return
    if (await this.wouldCycle(session, nodeId, parentId)) {
      throw platformError('validation', '不能把节点挂到自己的子树下')
    }
    await saveNamedOnSession(this.db, session)(RELATION_ENTITY, {
      id: legacyIdGenerator.next(),
      createTime: currentTimestamp(),
      graphVersion: 1,
      fromNodeId: parentId,
      toNodeId: nodeId,
      relation: 'contains',
      slot: '',
    }, { root: 'INSERT' })
  }

  /** 查 `nodeId` 当前父节点。 */
  private async parentOf(session: OrmSession, nodeId: string): Promise<string | null> {
    const rows = await this.db.queriesIn<{ readonly fromNodeId: unknown }>(
      session, RELATION_ENTITY, ['fromNodeId'],
    ).list({
      filters: [
        { kind: 'equals', property: 'relation', value: 'contains' },
        { kind: 'equals', property: 'toNodeId', value: nodeId },
      ],
      where: (table) => (table as unknown as RelationTable).graphId.isNull() as never,
    })
    const parent = rows[0]?.fromNodeId
    return parent === null || parent === undefined ? null : String(parent)
  }

  /** 沿父链向上走，看 `parentId` 是否落在 `nodeId` 的子树里。 */
  private async wouldCycle(session: OrmSession, nodeId: string, parentId: string): Promise<boolean> {
    let cursor: string | null = parentId
    const seen = new Set<string>()
    while (cursor !== null && !seen.has(cursor)) {
      if (cursor === nodeId) return true
      seen.add(cursor)
      cursor = await this.parentOf(session, cursor)
    }
    return false
  }
}

/** 把 `categoryId` 等 bigint body 字段收成字符串；`undefined` 表示没提交。 */
function longOrNull(body: Readonly<Record<string, unknown>>, field: string): string | null | undefined {
  const value = legacyBodyLong(body, field)
  return value === undefined ? undefined : value === null ? null : String(value)
}

function productValues(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of PRODUCT_TEXT_FIELDS) {
    const value = legacyBodyText(body, field)
    if (value !== undefined) values[field] = value
  }
  for (const field of PRODUCT_LONG_FIELDS) {
    const value = longOrNull(body, field)
    if (value !== undefined) values[field] = value
  }
  return values
}

function deviceValues(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of DEVICE_TEXT_FIELDS) {
    const value = legacyBodyText(body, field)
    if (value !== undefined) values[field] = value
  }
  for (const field of DEVICE_INT_FIELDS) {
    const value = legacyBodyInt(body, field)
    if (value !== undefined) values[field] = value
  }
  for (const field of DEVICE_NUMBER_FIELDS) {
    const value = numberOrNull(body[field])
    if (value !== undefined) values[field] = value
  }
  // installDate：前端把 Date 转成 `YYYY-MM-DDTHH:mm:ss`，这里原样存（列是 DATE，
  // 两种方言都接收 ISO 文本的前 10 位）。
  const installDate = legacyBodyText(body, 'installDate')
  if (installDate !== undefined) {
    values.installDate = installDate === null ? null : installDate.slice(0, 10)
  }
  return values
}

function requireId(body: Readonly<Record<string, unknown>>): string {
  const id = longOrNull(body, 'id')
  if (id === undefined || id === null) {
    throw platformError('validation', '请求参数 id 不能为空')
  }
  return id
}

function categoryEntity(kind: 'product' | 'device'): string {
  return kind === 'product' ? PRODUCT_CATEGORY_ENTITY : DEVICE_CATEGORY_ENTITY
}

/** 浮点数 body 字段：数字字符串都收；`null` 显式清空，缺席返回 undefined。 */
function numberOrNull(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    if (value.trim().length === 0) return undefined
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}
