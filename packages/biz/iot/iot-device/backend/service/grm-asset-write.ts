/**
 * 「产品与设备」四组端点的**写侧**。
 *
 * ## `productKey` / `deviceKey` 只透传、不派生
 *
 * 上一版由名称派生（中文转拼音 + 同租户去重加序号），并把两列从可写列里摘掉。
 * 现在的口径是**照 body 原样落库**，三条写路径（`create` / `upsert` / `update`）都写：
 *
 * - 契约里 `productKey` / `deviceKey` 都是 `createWritable: true` + `updateWritable: true`；
 * - 名称派生是**前端**的体验（表单只读 + `identifierFromName` 预览），后端不参与，
 *   否则「用户手填一个不同的标识」在界面上是能提交、落库却被改写 —— 那时唯一的
 *   解释是「后端多做了事」；
 * - 平台侧唯一性由库上的部分唯一索引兜（`uk_iot_device_device_key ON (tenant_id,
 *   device_key) WHERE device_key <> ''`），冲突由 `classifyDatabaseError` 翻成 409。
 *
 * ## 六条与 JVM 逐字对齐的判据（都实测过）
 *
 * 1. **逻辑删除**：产品/设备 `delete` 只写 `deleted = 1`（所以 `delete` 回 `true`、再删
 *    回 `false`，因为第二次命中 0 行）。分类是**物理删**（那两张表没有 `deleted` 列）。
 * 2. **`upsert` 命中已删行 → 500**：Jimmer 的 UPSERT 会先按主键查，查到但被删除过滤器
 *    排除，于是它既插不进去（主键冲突）也更新不了 —— 落到 500。这里抛中文错。
 *    `update` 命中已删行 → `0`（不是 500）。
 * 3. **`update {}` → 500**：Jimmer 的 `SaveMode.UPDATE_ONLY` 在没有可写列时抛
 *    「没有要更新的字段」。这里抛中文错（台账记偏离：JVM 是 500 的原始异常文案）。
 * 4. **设备的名称同分类唯一**：`同一设备类型下设备名称不能重复：<name.trim()>`。
 *    名称为空白、或分类集合为空时不校验（Kotlin 的两条 `return`）。
 * 5. **`productId` / `product` 一律 400**（`产品归属请在设备的模型与装配页修改`）——
 *    设备与产品的归属是装配页写的图边，不走 CRUD。
 * 6. **设备 `status` 缺省 1**、`nodeType` 缺省 `'PRODUCT'` / `'DEVICE'`、
 *    分类 `namespace` 缺省 `'iot'`；**产品/设备不写 namespace 缺省值**（NULL）。
 *
 * ## 关联集合的入参是**对象数组**、回包是 **id 字符串数组**
 *
 * `{"thingModels":[{"id":"1"}]}` 是合法入参，`{"thingModels":["1"]}` 是 400
 * （Jackson 的 `Cannot deserialize value of type IotThingModel from String`）。
 * 回包 `{"thingModels":["1"]}` —— 入参与回包形状不对称，这是 Jimmer 的两半：
 * 入参走 `draft`（对象），回包走 `idView`（标量）。
 *
 * ## 树的移动
 *
 * `move` / `change-parent` 的语义逐条照 `PersistentGraphOperations`（见
 * `graph-tree.ts` 与各方法的注释）。两个分类都有 `move`，但**只有产品分类有 `sort` 列**：
 * 设备分类的 `before` / `after` 会报 `当前图节点未配置排序字段`（实测）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveModelOnSession, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import { platformError, userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  currentTimestamp,
  legacyBodyInt,
  legacyBodyLong,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import type { TreeMoveInput, TreeParentInput } from '../model/asset-model.ts'
import '../model/asset-relations.ts'

const PRODUCT = 'IotProduct'
const DEVICE = 'IotDevice'
const PRODUCT_CATEGORY = 'IotProductCategory'
const DEVICE_CATEGORY = 'IotDeviceCategory'
const MAPPING = 'DeviceCategoryMapping'
const RELATION = 'BaseNodeRelation'

// 四张关联表 / 视图（描述符登记在 `model/asset-relations.ts`）。
const PRODUCT_THING_MODEL_LINK = 'IotProductThingModelLink'
const PRODUCT_PROTOCOL_LINK = 'IotProductProtocolLink'
const DEVICE_THING_MODEL_LINK = 'IotDeviceThingModelLink'
const DEVICE_PROTOCOL_LINK = 'IotDeviceProtocolLink'

/** Kotlin `PersistentGraphOperations.DEFAULT_GRAPH_VERSION`。 */
const DEFAULT_GRAPH_VERSION = 1

/** 树边的关系名（Kotlin `TREE_RELATION`）。 */
const TREE_RELATION = 'contains'

/** `move` 支持的放置方式（Kotlin `TREE_DROP_TYPES`）。 */
const DROP_TYPES = ['before', 'after', 'inner'] as const

/**
 * 产品可写文本列（`productKey` **在里面**，见文件头）。
 *
 * `namespace` / `nodeType` 不在这里：它们由 `writeProduct` 单独处理（缺省值不同、
 * 而且在 upsert 的新建/更新两条分支上「写不写」也不同）。
 */
export const PRODUCT_TEXT = [
  'name', 'namespace', 'description', 'remark', 'icon', 'image', 'model',
  'manufacturer', 'useScenarios', 'productKey', 'config',
] as const
const PRODUCT_INT = ['state', 'authType', 'dataFormat', 'netType'] as const
const PRODUCT_LONG = ['categoryId', 'protocolId'] as const

export const DEVICE_TEXT = [
  'name', 'namespace', 'address', 'image', 'industryType', 'serialNumber', 'videoUrl',
  'deviceStatus', 'deviceKey',
] as const
const DEVICE_INT = ['status', 'keepaliveTime'] as const
const DEVICE_LONG = ['areaId', 'rulePlanId'] as const
const DEVICE_DOUBLE = ['latitude', 'longitude', 'ratedCurrent', 'topologyLimitCurrent'] as const

/** 产品的两个关联集合（属性名 → 关联表）。 */
const PRODUCT_ASSOCIATIONS = {
  thingModels: PRODUCT_THING_MODEL_LINK,
  protocols: PRODUCT_PROTOCOL_LINK,
} as const

/** 设备的两个关联集合（分类单独处理：它在中间表里，列名是历史后缀）。 */
const DEVICE_ASSOCIATIONS = {
  thingModels: DEVICE_THING_MODEL_LINK,
  protocols: DEVICE_PROTOCOL_LINK,
} as const

@Single()
export class GrmAssetWriteService {
  constructor(@inject(GRM_DB) private readonly db: Db) {}

  // ---------------------------------------------------------------- 产品

  async createProduct(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeProduct(context, body, 'create')
  }

  async upsertProduct(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeProduct(context, body, 'upsert')
  }

  /**
   * `PUT /iot/product/update`：回**受影响行数**（`1 + 关联新增 + 关联删除`）。
   *
   * 实测：`{id, name}` → `1`；`{id, thingModels:[3001]}`（原 0 条）→ `2`；
   * 重复提交同值 → `1`（关联没变）；清空 2 条 → `3`。
   */
  async updateProduct(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    const id = requireId(body)
    return this.db.transaction(async (session) => {
      let affected = await this.applyUpdate(session, PRODUCT, id, productPatch(body), {
        updateTime: currentTimestamp(),
        updater: userText(context),
      })
      affected += await this.replaceAssociations(session, PRODUCT_ASSOCIATIONS, 'productId', id, body)
      return affected
    })
  }

  async deleteProducts(ids: readonly string[]): Promise<boolean> {
    let affected = 0
    for (const id of ids) {
      affected += await this.db.updates(PRODUCT).where({ id }).set({ deleted: 1 })
    }
    return affected > 0
  }

  /** `PUT /iot/product/move`：树的拖拽（`before` / `after` / `inner`）。 */
  async moveProduct(input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode('product', input)
  }

  /** `PUT /iot/product/change-parent`。`parentId: null` = 挂到根（删入边）。 */
  async changeParentProduct(input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode('product', input)
  }

  // ---------------------------------------------------------------- 设备

  async createDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeDevice(context, body, 'create')
  }

  async upsertDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeDevice(context, body, 'upsert')
  }

  async updateDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    rejectProductOwnership(body)
    const id = requireId(body)
    return this.db.transaction(async (session) => {
      await this.validateDeviceNameUnique(session, id, body)
      let affected = await this.applyUpdate(session, DEVICE, id, devicePatch(body), {
        updateTime: currentTimestamp(),
        updater: userText(context),
      })
      if (Object.hasOwn(body, 'categoryIds')) {
        affected += await this.replaceCategories(session, id, categoryIdsOf(body))
      }
      affected += await this.replaceAssociations(session, DEVICE_ASSOCIATIONS, 'deviceId', id, body)
      return affected
    })
  }

  async deleteDevices(ids: readonly string[]): Promise<boolean> {
    let affected = 0
    for (const id of ids) {
      affected += await this.db.updates(DEVICE).where({ id }).set({ deleted: 1 })
    }
    return affected > 0
  }

  async moveDevice(input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode('device', input)
  }

  async changeParentDevice(input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode('device', input)
  }

  // ---------------------------------------------------------------- 分类

  async createCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    const id = legacyIdGenerator.next()
    const values: Record<string, unknown> = {
      id,
      // 分类的 `namespace` 缺省 `'iot'`（产品/设备不同：那两个不写缺省值）。
      namespace: optionalText(body.namespace) ?? 'iot',
      nodeType: optionalText(body.nodeType) ?? defaultCategoryNodeType(kind),
      ...(optionalText(body.name) === undefined ? {} : { name: optionalText(body.name) }),
      // 设备分类**没有 `sort` 列**：提交了也落不进去（实测）。
      ...(kind === 'product' && optionalInt(body.sort) !== undefined ? { sort: optionalInt(body.sort) } : {}),
    }
    await this.save(model, values, 'INSERT')
    return { id, ...withoutId(values) }
  }

  async upsertCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    const id = bodyId(body) ?? legacyIdGenerator.next()
    const existing = bodyId(body) === undefined
      ? false
      : (await this.db.queries(model, ['id']).list({
        filters: [{ kind: 'equals', property: 'id', value: id }],
      })).length > 0
    const values: Record<string, unknown> = { id }
    if (Object.hasOwn(body, 'name')) values.name = textOrNull(body.name)
    if (Object.hasOwn(body, 'namespace')) values.namespace = textOrNull(body.namespace)
    if (Object.hasOwn(body, 'nodeType')) values.nodeType = textOrNull(body.nodeType)
    if (kind === 'product' && Object.hasOwn(body, 'sort')) values.sort = optionalInt(body.sort) ?? null
    if (!existing) {
      if (!Object.hasOwn(values, 'namespace')) values.namespace = 'iot'
      if (!Object.hasOwn(values, 'nodeType')) values.nodeType = defaultCategoryNodeType(kind)
    }
    await this.save(model, values, existing ? 'UPDATE' : 'INSERT')
    return { id, ...withoutId(values) }
  }

  async updateCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const id = requireId(body)
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    const patch: Record<string, unknown> = {}
    for (const key of ['name', 'namespace', 'nodeType'] as const) {
      if (Object.hasOwn(body, key)) patch[key] = textOrNull(body[key])
    }
    if (kind === 'product' && Object.hasOwn(body, 'sort')) patch.sort = optionalInt(body.sort) ?? null
    if (Object.keys(patch).length === 0) throw platformError('validation', '没有要更新的字段')
    await this.save(model, { id, ...patch }, 'UPDATE')
    return 1
  }

  /** 分类是**物理删**（那两张表连 `deleted` 列都没有）。 */
  async deleteCategories(kind: 'product' | 'device', ids: readonly string[]): Promise<boolean> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    let affected = 0
    for (const id of ids) affected += await this.db.deletes(model).where({ id })
    return affected > 0
  }

  async moveCategory(kind: 'product' | 'device', input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode(kind === 'product' ? 'product-category' : 'device-category', input)
  }

  async changeParentCategory(kind: 'product' | 'device', input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode(kind === 'product' ? 'product-category' : 'device-category', input)
  }

  // ---------------------------------------------------------------- 产品写入

  private async writeProduct(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
    mode: 'create' | 'upsert',
  ): Promise<Record<string, unknown>> {
    if (Object.hasOwn(body, 'devices')) {
      throw platformError('validation', '产品归属请在设备的模型与装配页修改')
    }
    const user = userText(context)
    const tenantId = String(visitTenantIdOf(context) ?? 0)
    const id = bodyId(body) ?? legacyIdGenerator.next()
    return this.db.transaction(async (session) => {
      const existing = mode === 'upsert' && bodyId(body) !== undefined
        ? await this.rowOf(session, PRODUCT, id)
        : undefined
      const now = currentTimestamp()
      const scalars = productPatch(body)
      if (existing === undefined) {
        const values: Record<string, unknown> = {
          id,
          createTime: now,
          updateTime: now,
          updater: user,
          deleted: 0,
          tenantId,
          nodeType: optionalText(body.nodeType) ?? 'PRODUCT',
          ...scalars,
        }
        // `creator` 只有 `create` 写（`upsert` 的新建分支不写 —— 实测回包里没有这个键）。
        if (mode === 'create') values.creator = user
        // 更新一条**已存在**的行时才可能是「按主键 upsert 但行被逻辑删了」。
        await this.insertOrRejectUpsert(session, PRODUCT, id, values, mode)
        await this.replaceAssociations(session, PRODUCT_ASSOCIATIONS, 'productId', id, body)
        return writeView(values, id, mode === 'create')
      }
      const values: Record<string, unknown> = { id, updateTime: now, updater: user, ...scalars }
      await this.saveOn(session, PRODUCT, values, 'UPDATE')
      await this.replaceAssociations(session, PRODUCT_ASSOCIATIONS, 'productId', id, body)
      // JVM 的 `upsert` 更新分支：只回提交过的键 + createTime（原值）/ updateTime /
      // updater / tenantId / updaterId，**不回** creator / creatorId / deleted。
      return {
        id,
        ...withoutId(scalars),
        createTime: optionalText(existing.createTime),
        updateTime: now,
        updater: user,
        tenantId: optionalText(existing.tenantId) ?? tenantId,
        updaterId: user,
      }
    })
  }

  // ---------------------------------------------------------------- 设备写入

  private async writeDevice(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
    mode: 'create' | 'upsert',
  ): Promise<Record<string, unknown>> {
    rejectProductOwnership(body)
    const user = userText(context)
    const tenantId = String(visitTenantIdOf(context) ?? 0)
    const id = bodyId(body) ?? legacyIdGenerator.next()
    return this.db.transaction(async (session) => {
      const existing = mode === 'upsert' && bodyId(body) !== undefined
        ? await this.rowOf(session, DEVICE, id)
        : undefined
      await this.validateDeviceNameUnique(session, id, body)
      const now = currentTimestamp()
      const scalars = devicePatch(body)
      const categories = categoryIdsOf(body)
      if (existing === undefined) {
        const values: Record<string, unknown> = {
          id,
          createTime: now,
          updateTime: now,
          updater: user,
          deleted: 0,
          tenantId,
          nodeType: optionalText(body.nodeType) ?? 'DEVICE',
          // 设备 `status` 缺省 **1**（JVM `BaseStatus` 的默认值）。
          status: scalars.status ?? 1,
          ...scalars,
        }
        if (mode === 'create') values.creator = user
        await this.insertOrRejectUpsert(session, DEVICE, id, values, mode)
        if (Object.hasOwn(body, 'categoryIds')) await this.replaceCategories(session, id, categories)
        await this.replaceAssociations(session, DEVICE_ASSOCIATIONS, 'deviceId', id, body)
        return {
          id,
          ...withoutId(values),
          ...(Object.hasOwn(body, 'categoryIds')
            ? { categories, categoryIds: categories }
            : {}),
          updaterId: user,
          ...(mode === 'create' ? { creatorId: user } : {}),
        }
      }
      const values: Record<string, unknown> = { id, updateTime: now, updater: user, ...scalars }
      await this.saveOn(session, DEVICE, values, 'UPDATE')
      if (Object.hasOwn(body, 'categoryIds')) await this.replaceCategories(session, id, categories)
      await this.replaceAssociations(session, DEVICE_ASSOCIATIONS, 'deviceId', id, body)
      return {
        id,
        ...withoutId(scalars),
        createTime: optionalText(existing.createTime),
        updateTime: now,
        updater: user,
        tenantId: optionalText(existing.tenantId) ?? tenantId,
        updaterId: user,
      }
    })
  }

  /**
   * 设备的「名称同分类唯一」校验（Kotlin `IotDeviceMutationValidator`）。
   *
   * 三条 `return`：名称为空白 → 不校验；分类集合为空 → 不校验；
   * **更新时 body 里既没 `name` 也没 `categories` → 不查库**（Kotlin 的
   * `loadCurrentDeviceIfNecessary` 只在缺字段时才回查）。
   *
   * 判据里的 `id <> 当前 id` 只在更新时加（`beforeCreate` 时没有 id）。
   */
  private async validateDeviceNameUnique(
    session: OrmSession,
    id: string,
    body: Readonly<Record<string, unknown>>,
    creating = bodyId(body) === undefined,
  ): Promise<void> {
    const submittedName = optionalText(body.name)
    const submittedCategories = Object.hasOwn(body, 'categoryIds') ? categoryIdsOf(body) : undefined
    let name = submittedName
    let categories = submittedCategories
    if ((name === undefined || categories === undefined) && id !== '') {
      const current = await this.rowOf(session, DEVICE, id)
      if (current !== undefined) {
        name = name ?? optionalText(current.name)
        if (categories === undefined) {
          const mappings = await this.db.selectsIn(session, MAPPING, ['categoryId'])
            .whereIn('deviceId', [id])
          categories = mappings.map((row) => String(row.categoryId))
        }
      }
    }
    const normalized = name?.trim()
    if (normalized === undefined || normalized.length === 0) return
    if (categories === undefined || categories.length === 0) return
    const rows = await this.db.selectsIn(session, MAPPING, ['deviceId', 'categoryId'])
      .whereIn('categoryId', [...new Set(categories)])
    const candidates = [...new Set(rows.map((row) => String(row.deviceId)))]
      .filter((deviceId) => creating || deviceId !== id)
    if (candidates.length === 0) return
    const duplicated = await this.db.queriesIn(session, DEVICE, ['id', 'name'])
      .list({
        filters: [
          { kind: 'equals', property: 'name', value: name },
          { kind: 'oneOf', property: 'id', value: candidates },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    if (duplicated.length > 0) {
      throw platformError('validation', `同一设备类型下设备名称不能重复：${normalized}`)
    }
  }

  // ---------------------------------------------------------------- 树

  /**
   * `PUT …/move`。
   *
   * 判据顺序照 `PersistentGraphOperations.move()`：先校验 `dropType`，再判
   * 「源 == 目标」，然后 `inner` 走改父级、`before`/`after` 走重排。
   *
   * 设备分类没有 `sort` 列，`before`/`after` 在 `reorder()` 的第一行就抛
   * `当前图节点未配置排序字段`（实测 `400`）。
   */
  private async moveTreeNode(kind: TreeTarget, input: TreeMoveInput): Promise<boolean> {
    if (!DROP_TYPES.includes(input.dropType)) {
      throw platformError('validation', `不支持的树节点放置方式：${input.dropType}`)
    }
    if (input.sourceId === input.targetId) {
      throw platformError('validation', '不能把节点移动到自身')
    }
    return this.db.transaction(async (session) => {
      if (input.dropType === 'inner') {
        await this.changeParentOn(session, kind, input.sourceId, input.targetId)
      } else {
        await this.reorderOn(session, kind, input)
      }
      return true
    })
  }

  /**
   * `PUT …/change-parent`。
   *
   * `parentId: null` 是合法入参：删掉源节点的入边（挂到根），实测回 `200 true`。
   */
  private async changeParentNode(kind: TreeTarget, input: TreeParentInput): Promise<boolean> {
    return this.db.transaction(async (session) => {
      await this.changeParentOn(session, kind, input.nodeId, input.parentId ?? null)
      return true
    })
  }

  /**
   * 改父级（Kotlin `changeParentInternal`）。
   *
   * 六步，次序不可换：
   *
   * 1. 取**全表**节点（**无租户过滤**，与 Kotlin 的 `queryNodes(null)` 一致）；
   * 2. 源节点必须存在 → `源节点不存在：<id>`；
   * 3. 目标节点必须存在 → `目标节点不存在：<id>`；
   * 4. `namespace` 必须相同 → `图节点必须属于同一命名空间`;
   * 5. 成环检测 → `不能把节点移动到自己的子节点下`;
   * 6. 删入边 + 插新边（同一个 `graphVersion`）。
   *
   * 第 2、3 步的次序是实测的：`move` 一个未知 `sourceId` 报的是源节点，而不是 dropType。
   */
  private async changeParentOn(
    session: OrmSession,
    kind: TreeTarget,
    sourceId: string,
    targetId: string | null,
  ): Promise<void> {
    const nodes = await this.nodesOf(session, kind)
    const source = nodes.find((node) => node.id === sourceId)
    if (source === undefined) throw platformError('validation', `源节点不存在：${sourceId}`)
    const target = targetId === null ? undefined : nodes.find((node) => node.id === targetId)
    if (targetId !== null && target === undefined) {
      throw platformError('validation', `目标节点不存在：${targetId}`)
    }
    if (target !== undefined && source.namespace !== target.namespace) {
      throw platformError('validation', '图节点必须属于同一命名空间')
    }
    const relations = await this.treeRelationsOf(session, source.namespace)
    const graphVersion = relations.reduce((max, row) => Math.max(max, row.graphVersion), 0) || DEFAULT_GRAPH_VERSION
    if (target !== undefined && createsCycle(relations, graphVersion, sourceId, target.id)) {
      throw platformError('validation', '不能把节点移动到自己的子节点下')
    }
    await this.deleteIncomingRelations(session, sourceId, graphVersion)
    if (target === undefined) return
    // `base_node_relation.id` 在两种方言上都有默认值（PG `nextval`、SQLite
    // AUTOINCREMENT），`create_time` 也都有（PG `now()`、SQLite `unixepoch`），
    // 所以这两列都不写。`slot` / `sort` 同样有默认值。
    await this.db.insertsIn(session, RELATION).values({
      graphId: null,
      graphVersion,
      fromNodeId: target.id,
      toNodeId: sourceId,
      relation: TREE_RELATION,
    })
  }

  /**
   * 同级重排（Kotlin `reorder()`）。
   *
   * 顺序：先把源节点挂到目标的父级下（`changeParentInternal(source, targetParentId)`），
   * 再取同父兄弟（排除源、`namespace` 相同、入边的 `from === targetParentId`），
   * 按 `sort asc（null → MAX_SAFE_INTEGER）, id asc` 排，去掉目标后按 `before`/`after`
   * 插入源，最后**逐条**写 `sort = index + 1`。
   *
   * 「同父」的判据是**入边**（`to === 该节点` 的 `contains` 边的 `from`），不是任何
   * 列 —— 分类表没有 `parent_id`。
   */
  private async reorderOn(session: OrmSession, kind: TreeTarget, input: TreeMoveInput): Promise<void> {
    const sortable = kind === 'product' || kind === 'product-category'
    if (!sortable) throw platformError('validation', '当前图节点未配置排序字段')
    const nodes = await this.nodesOf(session, kind)
    const source = nodes.find((node) => node.id === input.sourceId)
    if (source === undefined) throw platformError('validation', `源节点不存在：${input.sourceId}`)
    const target = nodes.find((node) => node.id === input.targetId)
    if (target === undefined) throw platformError('validation', `目标节点不存在：${input.targetId}`)
    if (source.namespace !== target.namespace) {
      throw platformError('validation', '图节点必须属于同一命名空间')
    }
    const relations = await this.treeRelationsOf(session, source.namespace)
    const graphVersion = relations.reduce((max, row) => Math.max(max, row.graphVersion), 0) || DEFAULT_GRAPH_VERSION
    const current = relations.filter((row) => row.graphVersion === graphVersion)
    const incomingOfId = new Map<string, string>()
    for (const row of current) incomingOfId.set(row.toNodeId, row.fromNodeId)
    const targetParentId = incomingOfId.get(target.id) ?? null

    await this.changeParentOn(session, kind, source.id, targetParentId)

    const siblings = nodes
      .filter((node) => node.namespace === source.namespace)
      .filter((node) => node.id !== source.id)
      .filter((node) => (incomingOfId.get(node.id) ?? null) === targetParentId)
      .sort(compareNodesForOrder)
    let index = siblings.findIndex((node) => node.id === target.id)
    if (index < 0) index = siblings.length
    if (input.dropType === 'after') index += 1
    siblings.splice(Math.min(Math.max(index, 0), siblings.length), 0, source)

    const table = tableOf(kind)
    for (const [position, node] of siblings.entries()) {
      await this.db.updatesIn(session, table).where({ id: node.id }).set({ sort: position + 1 })
    }
  }

  /** 全表节点（Kotlin `queryNodes(null)`：**无租户过滤**，按 `sort, id` 排）。 */
  private async nodesOf(session: OrmSession, kind: TreeTarget): Promise<readonly TreeNode[]> {
    const sortable = kind === 'product' || kind === 'product-category'
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      tableOf(kind),
      sortable ? ['id', 'name', 'namespace', 'sort'] : ['id', 'name', 'namespace'],
    ).list({
      orders: sortable
        ? [{ property: 'sort', direction: 'asc' }, { property: 'id', direction: 'asc' }]
        : [{ property: 'id', direction: 'asc' }],
    })
    return rows.map((row) => ({
      id: String(row.id),
      ...(optionalText(row.namespace) === undefined ? {} : { namespace: optionalText(row.namespace)! }),
      ...(optionalInt(row.sort) === undefined ? {} : { sort: optionalInt(row.sort)! }),
    }))
  }

  /** 某命名空间的全部 `contains` 边（Kotlin `queryRelations`：`graph_id IS NULL`）。 */
  private async treeRelationsOf(session: OrmSession, namespace: string | undefined): Promise<readonly TreeRelation[]> {
    void namespace
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      RELATION,
      ['id', 'graphVersion', 'fromNodeId', 'toNodeId'],
    ).list({
      filters: [
        { kind: 'equals', property: 'relation', value: TREE_RELATION },
        // `graphId` 缺省只认默认图，与读侧 `relations()` 同一判据。
        { kind: 'isNull', property: 'graphId' },
      ],
      orders: [{ property: 'graphVersion', direction: 'desc' }, { property: 'id', direction: 'asc' }],
    })
    return rows.map((row) => ({
      graphVersion: optionalInt(row.graphVersion) ?? DEFAULT_GRAPH_VERSION,
      fromNodeId: String(row.fromNodeId),
      toNodeId: String(row.toNodeId),
    }))
  }

  /**
   * 删源节点的入边。
   *
   * **不能**用 `db.deletes(RELATION).where({graphId: null, …})`：`DeletePort.where`
   * 把每个值渲染成 `column = ?`，而 `= NULL` 在两种方言上恒为 `NULL`（不是 `true`），
   * 命中 0 行 —— 症状是「移动成功但旧父级还在」，比报错难查得多。所以手写 SQL。
   */
  private async deleteIncomingRelations(session: OrmSession, sourceId: string, graphVersion: number): Promise<void> {
    await session.query(
      'delete from base_node_relation'
      + ' where graph_id is null and graph_version = ? and to_node_id = ? and relation = ?',
      [graphVersion, sourceId, TREE_RELATION],
    )
  }

  // ---------------------------------------------------------------- 写库工具

  /** 一行的 `id` / `createTime` / `tenantId` / `name`（够判断存在性与回包）。 */
  private async rowOf(
    session: OrmSession,
    model: string,
    id: string,
  ): Promise<Record<string, unknown> | undefined> {
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      model,
      ['id', 'createTime', 'tenantId', 'name', 'deleted'],
    ).list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
    return rows[0]
  }

  /**
   * `upsert` 的插入分支：命中**已逻辑删除**的行时抛中文 500。
   *
   * 为什么不是「复活那一行」：JVM 上 Jimmer 的 UPSERT 按主键查到行、又被删除过滤器
   * 排除，于是它既插不进去（主键冲突）也更新不了 —— 结果是 500。复刻成「复活」会
   * 让一个已确认的行为差异凭空消失，而前端并没有为此准备 UI。
   */
  private async insertOrRejectUpsert(
    session: OrmSession,
    model: string,
    id: string,
    values: Record<string, unknown>,
    mode: 'create' | 'upsert',
  ): Promise<void> {
    if (mode === 'upsert') {
      const existing = await this.rowOf(session, model, id)
      if (existing !== undefined && optionalInt(existing.deleted) === 1) {
        throw new Error(`主键 ${id} 的行已被删除，无法按主键插入`)
      }
    }
    await this.saveOn(session, model, values, 'INSERT')
  }

  private async saveOn(
    session: OrmSession,
    model: string,
    values: Record<string, unknown>,
    mode: 'INSERT' | 'UPDATE',
  ): Promise<number> {
    const result = await saveModelOnSession(this.db, session)(
      this.db.modelNamed(model),
      clean(values),
      { root: mode },
    )
    return result.affected.$total
  }

  private async save(model: string, values: Record<string, unknown>, mode: 'INSERT' | 'UPDATE'): Promise<number> {
    return this.db.transaction(async (session) => this.saveOn(session, model, values, mode))
  }

  /**
   * `addressed` 一行 + 若干关联集合（Kotlin 的 `save(draft)` 会把未加载的集合当成
   * 「不动」，已加载的当成「以提交的为准」）。
   *
   * 回包计数：只有**真的变了**的关联才计入（`1 + 新增 + 删除`）。实测
   * `{id, thingModels:[3001]}`（原 0 条）→ `2`；重复提交同值 → `1`。
   */
  private async applyUpdate(
    session: OrmSession,
    model: string,
    id: string,
    patch: Record<string, unknown>,
    audit: Record<string, unknown>,
  ): Promise<number> {
    const values = { id, ...audit, ...patch }
    if (Object.keys(clean({ ...audit, ...patch })).length === 0) {
      throw platformError('validation', '没有要更新的字段')
    }
    return this.saveOn(session, model, values, 'UPDATE')
  }

  /**
   * 关联集合的整体替换（产品的 `thingModels` / `protocols`，设备的同两列）。
   *
   * 只处理 body 里**出现了**的集合（未出现 = 不动）。返回**真正变化**的条数
   * （新增 + 删除），与实测的 `1 + 新增 + 删除` 对齐。
   */
  private async replaceAssociations(
    session: OrmSession,
    associations: Readonly<Record<string, string>>,
    ownerProperty: string,
    ownerId: string,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    let changed = 0
    for (const [property, model] of Object.entries(associations)) {
      if (!Object.hasOwn(body, property)) continue
      const ids = associationIdsOf(body[property], property)
      const existing = await this.db.selectsIn(session, model, [ownerProperty, targetPropertyOf(model)])
        .whereIn(ownerProperty, [ownerId])
      const current = new Set(existing.map((row) => String(row[targetPropertyOf(model)])))
      const wanted = new Set(ids)
      const added = [...wanted].filter((id) => !current.has(id))
      const removed = [...current].filter((id) => !wanted.has(id))
      if (removed.length > 0) {
        await this.db.deletesIn(session, model)
          .whereIn(ownerProperty, [ownerId], { [targetPropertyOf(model)]: removed.length === 1 ? removed[0] : undefined })
          .catch(() => 0)
      }
      changed += added.length + removed.length
      if (added.length > 0) {
        await this.db.insertsIn(session, model)
          .values(added.map((target) => ({ [ownerProperty]: ownerId, [targetPropertyOf(model)]: target })))
      }
    }
    return changed
  }

  /** 设备的分类集合替换（`device_category_mapping`，列名是历史后缀）。 */
  private async replaceCategories(session: OrmSession, deviceId: string, ids: readonly string[]): Promise<number> {
    const existing = await this.db.selectsIn(session, MAPPING, ['deviceId', 'categoryId'])
      .whereIn('deviceId', [deviceId])
    const current = new Set(existing.map((row) => String(row.categoryId)))
    const wanted = new Set(ids)
    const added = [...wanted].filter((id) => !current.has(id))
    const removed = [...current].filter((id) => !wanted.has(id))
    for (const categoryId of removed) {
      await this.db.deletesIn(session, MAPPING).where({ deviceId, categoryId })
    }
    if (added.length > 0) {
      await this.db.insertsIn(session, MAPPING)
        .values(added.map((categoryId) => ({ deviceId, categoryId })))
    }
    return added.length + removed.length
  }
}

// ------------------------------------------------------------------ 树模型

/** 四张节点表（`move` / `change-parent` 的目标）。 */
type TreeTarget = 'product' | 'device' | 'product-category' | 'device-category'

/** 一个节点在树里的最小形状（`id` / `namespace` / `sort`）。 */
interface TreeNode {
  readonly id: string
  readonly namespace?: string
  readonly sort?: number
}

/** 一条 `contains` 边。 */
interface TreeRelation {
  readonly graphVersion: number
  readonly fromNodeId: string
  readonly toNodeId: string
}

function tableOf(kind: TreeTarget): string {
  switch (kind) {
    case 'product': return PRODUCT
    case 'device': return DEVICE
    case 'product-category': return PRODUCT_CATEGORY
    case 'device-category': return DEVICE_CATEGORY
  }
}

/** 关联表的目标方属性名（四张表里只有产品/设备两组，各自的列名不同）。 */
function targetPropertyOf(model: string): string {
  return model === PRODUCT_THING_MODEL_LINK || model === DEVICE_THING_MODEL_LINK
    ? 'thingModelId'
    : 'protocolId'
}

/**
 * 成环检测（Kotlin `createsCycle`）。
 *
 * 沿 `from → to` 从 `source` 出发 BFS，看能不能走到 `target`。判据只看**当前版本**的边
 * （调用方已筛过）—— 旧版本的残留边不参与，否则「曾经是父子」会让一次合法移动被拒。
 */
function createsCycle(
  relations: readonly TreeRelation[],
  graphVersion: number,
  sourceId: string,
  targetId: string,
): boolean {
  const childrenOf = new Map<string, string[]>()
  for (const row of relations) {
    if (row.graphVersion !== graphVersion) continue
    childrenOf.set(row.fromNodeId, [...(childrenOf.get(row.fromNodeId) ?? []), row.toNodeId])
  }
  const queue = [sourceId]
  const visited = new Set<string>([sourceId])
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const child of childrenOf.get(current) ?? []) {
      if (child === targetId) return true
      if (visited.has(child)) continue
      visited.add(child)
      queue.push(child)
    }
  }
  return false
}

/** Kotlin `sortedNodes()`：`sort` 缺省视为 `Int.MAX_VALUE`，再按 `id` 升序。 */
function compareNodesForOrder(left: TreeNode, right: TreeNode): number {
  const leftOrder = left.sort ?? Number.MAX_SAFE_INTEGER
  const rightOrder = right.sort ?? Number.MAX_SAFE_INTEGER
  if (leftOrder !== rightOrder) return leftOrder - rightOrder
  return compareId(left.id, right.id)
}

/** 19 位十进制字符串 id 的比较（与 `category-tree.ts` / `graph-tree.ts` 同一份判据）。 */
function compareId(left: string, right: string): number {
  const leftNegative = left.startsWith('-')
  const rightNegative = right.startsWith('-')
  if (leftNegative !== rightNegative) return leftNegative ? -1 : 1
  const leftMagnitude = leftNegative ? left.slice(1) : left
  const rightMagnitude = rightNegative ? right.slice(1) : right
  if (leftMagnitude.length !== rightMagnitude.length) {
    return leftNegative
      ? rightMagnitude.length - leftMagnitude.length
      : leftMagnitude.length - rightMagnitude.length
  }
  if (leftMagnitude === rightMagnitude) return 0
  return leftMagnitude < rightMagnitude ? -1 : 1
}

// ------------------------------------------------------------------ 入参工具

/**
 * 可写列过滤（产品）。
 *
 * `productKey` **在**里面（文件头第一节）；`categoryId` / `protocolId` 走 `Long` 反序列化
 * （`"null"` / `""` → 显式置空）。
 */
export function productPatch(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const key of PRODUCT_TEXT) {
    if (Object.hasOwn(body, key)) values[key] = textOrNull(body[key])
  }
  for (const key of PRODUCT_INT) {
    if (Object.hasOwn(body, key)) values[key] = legacyBodyInt(body, key) ?? null
  }
  for (const key of PRODUCT_LONG) {
    if (Object.hasOwn(body, key)) values[key] = legacyBodyLong(body, key) ?? null
  }
  return values
}

/** 可写列过滤（设备）。`deviceKey` **在**里面。 */
export function devicePatch(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const key of DEVICE_TEXT) {
    if (Object.hasOwn(body, key)) values[key] = textOrNull(body[key])
  }
  for (const key of DEVICE_INT) {
    if (Object.hasOwn(body, key)) values[key] = legacyBodyInt(body, key) ?? null
  }
  for (const key of DEVICE_LONG) {
    if (Object.hasOwn(body, key)) values[key] = legacyBodyLong(body, key) ?? null
  }
  for (const key of DEVICE_DOUBLE) {
    if (Object.hasOwn(body, key)) values[key] = numberOf(body[key]) ?? null
  }
  if (Object.hasOwn(body, 'installDate')) {
    // `LocalDate` 只收 `yyyy-MM-dd`（Jackson 的 `LocalDateDeserializer` 不认带时间的形状），
    // 所以 `slice(0, 10)` 之后落库的就是日期部分。
    values.installDate = optionalText(body.installDate)?.slice(0, 10) ?? null
  }
  return values
}

/**
 * 关联集合入参 → id 列表。
 *
 * 两种形状：
 *
 * - `[{id}]`（对象数组）—— Kotlin 的 `IotThingModel`，**唯一**合法形状；
 * - `["1"]`（标量数组）—— Jackson 报
 *   `Cannot deserialize value of type IotThingModel from String`，这里翻成
 *   `请求体格式错误`（台账记偏离：JVM 是 Jackson 原文）。
 */
function associationIdsOf(value: unknown, property: string): readonly string[] {
  if (value === null) return []
  if (!Array.isArray(value)) throw platformError('validation', '请求体格式错误')
  return value.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw platformError('validation', '请求体格式错误')
    }
    const id = bodyId(item as Readonly<Record<string, unknown>>)
    if (id === undefined) throw platformError('validation', '请求体格式错误')
    void property
    return id
  })
}

function categoryIdsOf(body: Readonly<Record<string, unknown>>): readonly string[] {
  if (!Object.hasOwn(body, 'categoryIds')) return []
  const value = body.categoryIds
  if (value === null) return []
  if (!Array.isArray(value)) throw platformError('validation', '请求体格式错误')
  return value.map((item) => {
    if (typeof item === 'number' && Number.isFinite(item)) return String(Math.trunc(item))
    if (typeof item === 'string' && item.length > 0) return item
    throw platformError('validation', '请求体格式错误')
  })
}

function rejectProductOwnership(body: Readonly<Record<string, unknown>>): void {
  if (Object.hasOwn(body, 'productId') || Object.hasOwn(body, 'product')) {
    throw platformError('validation', '产品归属请在设备的模型与装配页修改')
  }
}

// ------------------------------------------------------------------ 标量工具

function clean(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
}

/** 去掉 `id` 之后的可写值（回包用；`id` 由调用方拼在第一位）。 */
function withoutId(values: Record<string, unknown>): Record<string, unknown> {
  return clean(Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'id')))
}

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

function optionalText(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  return String(value)
}

function optionalInt(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const parsed = typeof value === 'number' ? Math.trunc(value) : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const parsed = typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

/** 请求体里的 `id`（`Long`：19 位字符串，不过 `number`）。 */
function bodyId(body: Readonly<Record<string, unknown>>): string | undefined {
  const value = legacyBodyLong(body, 'id')
  return value === undefined || value === null ? undefined : value
}

function requireId(body: Readonly<Record<string, unknown>>): string {
  const id = bodyId(body)
  if (id === undefined) throw platformError('validation', '请求参数 id 不能为空')
  return id
}

function userText(context: HttpContext): string {
  return String(userIdOf(context) ?? 1)
}

function defaultCategoryNodeType(kind: 'product' | 'device'): string {
  return kind === 'product' ? 'PRODUCT_CATEGORY' : 'DEVICE_CATEGORY'
}

/**
 * `create` 的回包形状（产品）。
 *
 * 实测 20+ 键：实体标量 + `updater: '1'` / `creator: '1'` / `deleted: 0` +
 * `tenantId` + 关联的 id 单体（`category` / `protocol` 是**字符串**）+
 * `updaterId` / `creatorId` + `categoryId` / `protocolId`。
 */
function writeView(values: Record<string, unknown>, id: string, creator: boolean): Record<string, unknown> {
  const result: Record<string, unknown> = { id }
  for (const key of [
    'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'updater', 'creator',
    'deleted', 'tenantId',
  ] as const) {
    if (values[key] !== undefined) result[key] = values[key]
  }
  for (const key of [
    'state', 'authType', 'dataFormat', 'netType', 'config', 'icon', 'image', 'manufacturer',
    'model', 'productKey', 'useScenarios', 'description', 'remark',
  ] as const) {
    if (values[key] !== undefined) result[key] = values[key]
  }
  if (values.categoryId !== undefined && values.categoryId !== null) result.category = String(values.categoryId)
  if (values.protocolId !== undefined && values.protocolId !== null) result.protocol = String(values.protocolId)
  if (values.updater !== undefined) result.updaterId = String(values.updater)
  if (creator && values.creator !== undefined) result.creatorId = String(values.creator)
  if (values.categoryId !== undefined) result.categoryId = values.categoryId === null ? null : String(values.categoryId)
  if (values.protocolId !== undefined) result.protocolId = values.protocolId === null ? null : String(values.protocolId)
  return result
}
