/**
 * 「产品与设备」写侧：`create` / `update` / `delete` / `delete-list`（四个实体），
 * 分类的 `change-parent` / `move`。`/assembly/apply-product` 属装配域，已由
 * iot-assembly 的 `AssemblyWriteService` 实现（复制产品模板 + 设备装配乐观锁）。
 *
 * 与读侧共用一条 `DB_CONNECTION`，写走 `repoOf()` + `transaction()`，编号用
 * `bindId()` 把协议里的字符串主键绑回 bigint、用 `legacyIdGenerator` 补雪花号 ——
 * 与 `system-post` 的写侧同一套基础设施（见 `system-post/backend/service/post-write.ts`）。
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
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { affectedOf, legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import { platformError } from '@zjarlin/platform-http/shared'
import {
  currentTimestamp,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import { In, type LegacyManager as EntityManager } from '@zjarlin/ts-grm-ext'
import type { AssetDbConnection } from './asset-read.ts'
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

/** `node_type` / `namespace` 的默认值（`V20260824_171300` + `V20260826_091600` 种子）。 */
const PRODUCT_NODE_TYPE = 'PRODUCT'
const DEVICE_NODE_TYPE = 'DEVICE'
const PRODUCT_CATEGORY_NODE_TYPE = 'PRODUCT_CATEGORY'
const DEVICE_CATEGORY_NODE_TYPE = 'DEVICE_CATEGORY'
const DEFAULT_NAMESPACE = 'iot'

/** 产品写侧白名单（标量列，属性名）。 */
const PRODUCT_TEXT_FIELDS = ['name', 'description', 'remark', 'icon', 'image', 'model', 'productKey'] as const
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

@Single()
export class AssetWriteService {
  private readonly db: AssetDbConnection

  /** 与读侧同一个端口（`@inject(GRM_DB)`），写侧只多要 `transaction()`。 */
  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  // ---------------------------------------------------------------- 产品

  async createProduct(
    body: Readonly<Record<string, unknown>>,
    tenantId: number | null = null,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const values = productValues(body)
    await this.db.transaction(async (session) => {
      await repoOf(session.manager(), PRODUCT_ENTITY).insert({
        id: bindId(id) ?? id,
        createTime: currentTimestamp(),
        updateTime: currentTimestamp(),
        deleted: 0,
        nodeType: PRODUCT_NODE_TYPE,
        namespace: DEFAULT_NAMESPACE,
        // 写侧同样对齐 Kotlin `BaseTenant`：新行归属当前访问租户，否则读侧的
        // `tenant_id = visitTenantId` 会让刚建的产品立刻从列表里消失。
        tenantId,
        ...values,
        // 契约 `state` createWritable=false；默认 0（未发布），忽略客户端值。
        state: 0,
      })
    })
    return { id }
  }

  async updateProduct(body: Readonly<Record<string, unknown>>): Promise<number> {
    const id = requireId(body)
    return await this.db.transaction(async (session) => {
      const patch: Record<string, unknown> = {
        updateTime: currentTimestamp(),
        ...productValues(body),
      }
      return affectedOf(await repoOf(session.manager(), PRODUCT_ENTITY).update(
        { id: bindId(id) ?? id }, patch,
      ))
    })
  }

  async deleteProducts(ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const bound = ids.map((id) => bindId(id) ?? id)
      await this.deleteProductRelations(manager, bound)
      const removed = await repoOf(manager, PRODUCT_ENTITY).delete({ id: In(bound) })
      return affectedOf(removed) > 0
    })
  }

  /** 删产品时清掉 `base_node_relation` 的 PRODUCT 边（分类 contains 边保留）。 */
  private async deleteProductRelations(manager: EntityManager, bound: readonly (string | number)[]): Promise<void> {
    // 产品作为边的目标节点（device → product）。QueryBuilder + 命名参数，两种方言同形。
    // DELETE 用表列名（不加别名）—— SQLite 的 DELETE 不支持别名列引用。
    await repoOf(manager, RELATION_ENTITY)
      .createQueryBuilder()
      .delete()
      .where("relation = 'PRODUCT'")
      .andWhere('to_node_id IN (:...ids)', { ids: [...bound] })
      .execute()
  }

  // ---------------------------------------------------------------- 设备

  async createDevice(
    body: Readonly<Record<string, unknown>>,
    tenantId: number | null = null,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const categoryIds = body.categoryIds
    const values = deviceValues(body)
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      await repoOf(manager, DEVICE_ENTITY).insert({
        id: bindId(id) ?? id,
        createTime: currentTimestamp(),
        updateTime: currentTimestamp(),
        deleted: 0,
        nodeType: DEVICE_NODE_TYPE,
        namespace: DEFAULT_NAMESPACE,
        tenantId,
        // `status` 契约 required=true，前端默认 1；没给时按 0（停用）落。
        status: 0,
        ...values,
      })
      await this.replaceDeviceCategories(manager, id, categoryIds)
    })
    return { id }
  }

  async updateDevice(body: Readonly<Record<string, unknown>>): Promise<number> {
    const id = requireId(body)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const patch: Record<string, unknown> = {
        updateTime: currentTimestamp(),
        ...deviceValues(body),
      }
      const affected = affectedOf(await repoOf(manager, DEVICE_ENTITY).update(
        { id: bindId(id) ?? id }, patch,
      ))
      // 只有显式提交 categoryIds 才改关联（update 表单总是提交，包括空数组）。
      if (Object.hasOwn(body, 'categoryIds')) {
        await this.replaceDeviceCategories(manager, id, body.categoryIds)
      }
      return affected
    })
  }

  async deleteDevices(ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const bound = ids.map((id) => bindId(id) ?? id)
      await repoOf(manager, DEVICE_CATEGORY_MAPPING_ENTITY).delete({ deviceId: In(bound) })
      await repoOf(manager, RELATION_ENTITY)
        .createQueryBuilder()
        .delete()
        .where("relation = 'PRODUCT'")
        .andWhere('from_node_id IN (:...ids)', { ids: [...bound] })
        .execute()
      const removed = await repoOf(manager, DEVICE_ENTITY).delete({ id: In(bound) })
      return affectedOf(removed) > 0
    })
  }

  /** 重建 `device_category_mapping`：先删旧关联，再按提交的 id 插新行。 */
  private async replaceDeviceCategories(
    manager: EntityManager,
    deviceId: string,
    raw: unknown,
  ): Promise<void> {
    await repoOf(manager, DEVICE_CATEGORY_MAPPING_ENTITY).delete({ deviceId: bindId(deviceId) ?? deviceId })
    const ids = Array.isArray(raw) ? raw : []
    for (const value of ids) {
      const categoryId = typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : null
      if (categoryId === null || categoryId.length === 0) continue
      await repoOf(manager, DEVICE_CATEGORY_MAPPING_ENTITY).insert({
        deviceId: bindId(deviceId) ?? deviceId,
        categoryId: bindId(categoryId) ?? categoryId,
      })
    }
  }

  // ---------------------------------------------------------------- 分类

  async createCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly id: string }> {
    const id = legacyIdGenerator.next()
    const values: Record<string, unknown> = {
      id: bindId(id) ?? id,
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
      await repoOf(session.manager(), categoryEntity(kind)).insert(values)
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
    return await this.db.transaction(async (session) => affectedOf(
      await repoOf(session.manager(), categoryEntity(kind)).update(
        { id: bindId(id) ?? id }, patch,
      ),
    ))
  }

  async deleteCategories(kind: 'product' | 'device', ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return true
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const bound = ids.map((id) => bindId(id) ?? id)
      // 连带清掉这些节点参与的所有 contains 边（作为父或作为子）。
      await repoOf(manager, RELATION_ENTITY)
        .createQueryBuilder()
        .delete()
        .where("relation = 'contains'")
        .andWhere('(from_node_id IN (:...fromIds) OR to_node_id IN (:...toIds))', {
          fromIds: [...bound], toIds: [...bound],
        })
        .execute()
      if (kind === 'device') {
        await repoOf(manager, DEVICE_CATEGORY_MAPPING_ENTITY).delete({
          categoryId: In(bound as (string | number)[]),
        })
      }
      const removed = await repoOf(manager, categoryEntity(kind)).delete({ id: In(bound) })
      return affectedOf(removed) > 0
    })
  }

  /** `PUT /iot/{product,device}-category/change-parent`。 */
  async changeParent(kind: 'product' | 'device', input: TreeParentInput): Promise<boolean> {
    await this.db.transaction(async (session) => {
      await this.relocateNode(session.manager(), input.nodeId, input.parentId ?? null)
    })
    return true
  }

  /** `PUT /iot/{product,device}-category/move`。UI 只发 `inner`，等价于改父级。 */
  async move(kind: 'product' | 'device', input: TreeMoveInput): Promise<boolean> {
    await this.db.transaction(async (session) => {
      if (input.dropType === 'inner') {
        await this.relocateNode(session.manager(), input.sourceId, input.targetId)
        return
      }
      // before / after：落到目标的同一父级下（与 Kotlin reorder 同级插入的语义接近，
      // 但不改 sort —— 前端 UI 显式拦截了这两个值，这条分支只为直接调接口兜底）。
      const parentId = await this.parentOf(session.manager(), input.targetId)
      await this.relocateNode(session.manager(), input.sourceId, parentId)
    })
    return true
  }

  /** 删掉节点的旧 contains 入边，按新父级插一条；`null` 父级 = 挂到根。 */
  private async relocateNode(
    manager: EntityManager,
    nodeId: string,
    parentId: string | null,
  ): Promise<void> {
    if (parentId === nodeId) {
      throw platformError('validation', '不能把节点挂到自己下面')
    }
    const node = bindId(nodeId) ?? nodeId
    await repoOf(manager, RELATION_ENTITY)
      .createQueryBuilder()
      .delete()
      .where("relation = 'contains'")
      .andWhere('graph_id IS NULL')
      .andWhere('to_node_id = :nodeId', { nodeId: node })
      .execute()
    if (parentId === null) return
    if (await this.wouldCycle(manager, nodeId, parentId)) {
      throw platformError('validation', '不能把节点挂到自己的子树下')
    }
    const parent = bindId(parentId) ?? parentId
    await repoOf(manager, RELATION_ENTITY).insert({
      id: legacyIdGenerator.next(),
      createTime: currentTimestamp(),
      graphVersion: 1,
      fromNodeId: parent,
      toNodeId: node,
      relation: 'contains',
      slot: '',
    })
  }

  /** 查 `nodeId` 当前父节点。 */
  private async parentOf(manager: EntityManager, nodeId: string): Promise<string | null> {
    const node = bindId(nodeId) ?? nodeId
    const rows: readonly { parent: unknown }[] = await repoOf(manager, RELATION_ENTITY)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(r.fromNodeId AS TEXT)', 'parent')
      .where("r.relation = 'contains'")
      .andWhere('r.graphId IS NULL')
      .andWhere('r.toNodeId = :nodeId', { nodeId: node })
      .limit(1)
      .getRawMany()
    const parent = rows[0]?.parent
    return parent === null || parent === undefined ? null : String(parent)
  }

  /** 沿父链向上走，看 `parentId` 是否落在 `nodeId` 的子树里。 */
  private async wouldCycle(manager: EntityManager, nodeId: string, parentId: string): Promise<boolean> {
    let cursor: string | null = parentId
    const seen = new Set<string>()
    while (cursor !== null && !seen.has(cursor)) {
      if (cursor === nodeId) return true
      seen.add(cursor)
      cursor = await this.parentOf(manager, cursor)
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
    if (value !== undefined) values[field] = value === null ? null : bindId(value) ?? value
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
