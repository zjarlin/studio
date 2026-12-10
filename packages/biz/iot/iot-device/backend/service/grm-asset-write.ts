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
 * `graph-tree.ts` 与各方法的注释）。
 *
 * ## 为什么这些判据函数是 `export` 的
 *
 * `dropNotNullNulls` / `creatorOf` / `categoryIdsOf` / `writeView` / `deviceWriteView`
 * 等都是**纯函数**，而且每一条判据都是「对拍抓出来的、tsc 抓不到」的那一类：
 * 折叠了哪几个 `null`、回包里哪些键该缺席、关联段排在哪。
 * 导出它们是为了让 `tests/asset-write-rules.test.ts` 直接钉住判据本身，
 * 而不是为了给别的模块调用 —— 与 `productPatch` / `devicePatch` 同一处置。两个分类都有 `move`，但**只有产品分类有 `sort` 列**：
 * 设备分类的 `before` / `after` 会报 `当前图节点未配置排序字段`（实测）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, saveModelOnSession, type Db, type FieldFilter, type OrmSession } from '@zjarlin/grm-db/backend'
import { platformError, userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
import { stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { optionalText as optionalTextOf, optionalTextOrUndefined } from '@zjarlin/scalar-kit/shared'
import {
  currentTimestamp,
  dateTimeText,
  legacyBodyInt,
  legacyBodyLong,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import { normalizeDeviceConfig, normalizeDisplayConfig } from './grm-asset-read.ts'
import {
  DEVICE_FIELDS,
  PRODUCT_CATEGORY_FIELDS,
  PRODUCT_FIELDS,
  CATEGORY_FIELDS,
  readAssetBody,
  type AssetBodyValues,
  type ReadAssetOptions,
} from './asset-body-rules.ts'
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
 * `nodeType` **也在里面**：`writeProduct` 只在**新建**分支给它缺省值（`'PRODUCT'`），
 * 而 `update` / `upsert`（命中已有行）上是「提交了就写」。
 *
 * 这一点在写侧对拍里被漏过很久：`PUT /iot/product/update {"id":P,"nodeType":"BBB"}`
 * 在 JVM 落 `BBB`，在 TS 落**原值不变**（实测 `iot_product.node_type = 'PRODUCT'`）——
 * 库层不报错、回包也只有 `{"data":1}`，所以三层判据里只有「增删集合」那一层能看见，
 * 而它比的是「行是否变动」而不是「列值」。补进去之后 `p.update.node-type` /
 * `p.upsert.existing-nodetype` 两条用例才真正在测东西。
 */
export const PRODUCT_TEXT = [
  'name', 'namespace', 'nodeType', 'description', 'remark', 'icon', 'image', 'model',
  'manufacturer', 'useScenarios', 'productKey', 'config',
] as const
const PRODUCT_INT = ['state', 'authType', 'dataFormat', 'netType'] as const
const PRODUCT_LONG = ['categoryId', 'protocolId'] as const

/**
 * 设备可写文本列。`nodeType` 与产品同一条理（见 {@link PRODUCT_TEXT} 上面那段）：
 * 新建分支给缺省 `'DEVICE'`，`update` / `upsert`（已有行）上提交了就写。
 */
export const DEVICE_TEXT = [
  'name', 'namespace', 'nodeType', 'address', 'image', 'industryType', 'serialNumber',
  'videoUrl', 'deviceStatus', 'deviceKey',
] as const

/**
 * 设备的两个 **JSONB 对象列**（`config` / `displayConfig`）—— 与 {@link DEVICE_TEXT}
 * 分开，因为它们不能走 `textOrNull()`。
 *
 * ## 缺陷现场（真库 `wt_asset_cmp_ts` vs JVM `wt_asset_cmp_jvm`）
 *
 * 这两列原先**不在任何一个字段白名单里**（`DEVICE_TEXT` / `DEVICE_INT` /
 * `DEVICE_LONG` / `DEVICE_DOUBLE` 都没有它们），于是 `devicePatch()` 从不把它们收进
 * `values`，`insert` 里根本没有这两列。实测：
 *
 * ```
 * POST /iot/device/create {name, deviceKey, displayConfig:{twoDimensional:{x:1,width:3}}}
 *   TS  : 200，get 回 displayConfig = null，库里 display_config 为空
 *   JVM : 200，get 回 {"twoDimensional":{"x":1.0,"y":null,"height":null,"width":3.0},
 *                      "threeDimensional":null}
 * ```
 *
 * 这条缺陷的形状是**静默丢字段**：请求 200、回包里也看不出来，只有下一次 `get`
 * 才发现少了一半。
 *
 * ## 两列的入参判据**不一样**（2026-12-01 逐形状复测 JVM `:48098`）
 *
 * 我第一版把两列合成一条「对象 stringify、字符串原样落」，理由写的是
 * 「Jackson 对 `jsonb` 接受 JSON 文本」。**这条理由是错的**，而且错在只测了
 * `displayConfig` 就套给了 `config`（同一个坑，台账第 36 轮教训 15 的形状）。
 * 逐形状重测之后，两列是分开的两套判据：
 *
 * | 传入 | `config` | `displayConfig` |
 * | --- | --- | --- |
 * | `{}` / 合法对象 | 200（未知键被 DTO **丢掉**） | 200（未知键**保留**并回显） |
 * | JSON 对象文本 `'{"modbus":{}}'` | **400** `Cannot construct instance of IotDeviceConfig` | 200（用它建对象） |
 * | 空串 `''` | **400** `Cannot coerce empty String ("")` | **400** `设备展示配置字符串不能为空` |
 * | `'null'` / `'abc'` / `'[1,2]'` | **400** | **400** |
 * | 数组 `[1,2]` / 标量 `5` / `true` | **400** | **400** |
 * | `null` | 200 → 列真 NULL | 200 → 列真 NULL |
 *
 * 也就是说：
 *
 * - `config` 是「**只收对象**」，字符串一律 400 —— 它连「JSON 文本」这个转义形状都
 *   不认（`config='{}'` 也 400），所以实现里 `typeof value === 'string'` 必须抛。
 * - `displayConfig` 是「**收对象，也收能 parse 成对象的字符串**」，且那层解析有自己
 *   的文案（空串与非对象两种错误都能在 JVM 上报出来）。字符串落库时**原样落**
 *   而不是二次 encode —— 落到 `jsonb` 列上反正会被重新解析，原样落才能让
 *   `'{"twoDimensional":{"x":2}}'` 变成一个真对象。
 *
 * ## 为什么产品侧的 `config` 又是第三套
 *
 * `iot_product.config` 在 JVM 是 `String`（`IotProductDraft.Builder["config"]`），
 * 传对象直接 400 `Cannot deserialize value of type java.lang.String`，传字符串原样落。
 * 所以**同一个属性名 `config` 在三处有三种语义**：产品是 String、设备是 jsonb 对象、
 * 设备的 `displayConfig` 是 jsonb 对象或 JSON 文本。这正是不能把它们塞进同一个
 * `textOrNull()` 白名单的原因。
 */
export const DEVICE_JSON = ['config', 'displayConfig'] as const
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
    // 请求体的反序列化判据**先**跑（JVM 上它在业务逻辑之前，形状错就不碰库）。
    // `readAssetBody()` 抛的是 `platformError('validation')`，平台层翻成 400。
    const parsed = splitProductBody(body)
    const id = requireId(body)
    const tenantId = visitTenantIdOf(context)
    return this.db.transaction(async (session) => {
      const affected = await this.applyUpdate(
        session,
        PRODUCT,
        id,
        dropNotNullNulls(parsed.values, PRODUCT_NOT_NULL),
        {
          updateTime: currentTimestamp(),
          updater: userText(context),
        },
        tenantId,
      )
      const associationAffected = await this.replaceAssociations(
        session, PRODUCT_ASSOCIATIONS, 'productId', id, parsed, tenantId,
      )
      return affected + associationAffected
    })
  }

  /**
   * `DELETE /iot/product/delete` / `-list`：逻辑删（`deleted = 1`），回「有没有删到一行」。
   *
   * ## `where({ deleted: 0 })` 不是优化，是 JVM 的语义
   *
   * 实测（`:48098`）连删同一个 id 两次：
   *
   * ```
   * 第一次 → 200 {"data":true}
   * 第二次 → 200 {"data":false}
   * ```
   *
   * 原因是 Jimmer 的逻辑删除**自动补** `deleted <> 1`（`@LogicalDeleted` 那张表的
   * 过滤器），于是已删的行对 `UPDATE` 不可见、命中 0 行。不补这一条的症状是
   * **第二次也回 `true`** —— 回包看起来「删成功」，实际上那一行早就不在列表里了。
   *
   * 同仓 `system-foundation` 的 `deleteAll()` 一直是这个写法（那里 `where({deleted: 0})`
   * 与 `whereIn('id', ids)` 一起发），IoT 这两处漏了。
   *
   * 顺带确认过**不写** `update_time` / `updater`：真库实测软删后那两列原样
   * （`foundation-write.ts` 的 `deleteAll()` 注释里有同一句）。
   */
  async deleteProducts(context: HttpContext, ids: readonly string[]): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    let affected = 0
    for (const id of ids) {
      affected += await this.db.updates(PRODUCT)
        .where({ id, deleted: 0, ...tenantFilterValue(tenantId) })
        .set({ deleted: 1 })
    }
    return affected > 0
  }

  /** `PUT /iot/product/move`：树的拖拽（`before` / `after` / `inner`）。 */
  async moveProduct(context: HttpContext, input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode('product', input, visitTenantIdOf(context))
  }

  /** `PUT /iot/product/change-parent`。`parentId: null` = 挂到根（删入边）。 */
  async changeParentProduct(context: HttpContext, input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode('product', input, visitTenantIdOf(context))
  }

  // ---------------------------------------------------------------- 设备

  async createDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeDevice(context, body, 'create')
  }

  async upsertDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.writeDevice(context, body, 'upsert')
  }

  async updateDevice(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    const parsed = splitDeviceBody(body)
    rejectProductOwnership(body)
    const id = requireId(body)
    const tenantId = visitTenantIdOf(context)
    return this.db.transaction(async (session) => {
      await this.validateDeviceNameUnique(session, id, body, parsed, tenantId)
      const affected = await this.applyUpdate(
        session,
        DEVICE,
        id,
        dropNotNullNulls(parsed.values, DEVICE_NOT_NULL),
        {
          updateTime: currentTimestamp(),
          updater: userText(context),
        },
        tenantId,
      )
      const categoryAffected = parsed.categories === undefined
        ? 0
        : await this.replaceCategories(session, id, parsed.categories, tenantId)
      const associationAffected = await this.replaceAssociations(
        session, DEVICE_ASSOCIATIONS, 'deviceId', id, parsed, tenantId,
      )
      return affected + categoryAffected + associationAffected
    })
  }

  /**
   * `DELETE /iot/device/delete` / `-list`。与 {@link deleteProducts} 同一条判据
   * （`where({ deleted: 0 })` 让已删的行不命中，于是第二次回 `false`）—— 实测同样。
   */
  async deleteDevices(context: HttpContext, ids: readonly string[]): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    let affected = 0
    for (const id of ids) {
      affected += await this.db.updates(DEVICE)
        .where({ id, deleted: 0, ...tenantFilterValue(tenantId) })
        .set({ deleted: 1 })
    }
    return affected > 0
  }

  async moveDevice(context: HttpContext, input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode('device', input, visitTenantIdOf(context))
  }

  async changeParentDevice(context: HttpContext, input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode('device', input, visitTenantIdOf(context))
  }

  // ---------------------------------------------------------------- 分类

  async createCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    const scalars = categoryScalars(kind, body)
    const id = legacyIdGenerator.next()
    const values: Record<string, unknown> = { id, ...scalars.values }
    // 分类的 `namespace` 缺省 `'iot'`（产品/设备不同：那两个不写缺省值）。
    if (!Object.hasOwn(values, 'namespace')) values.namespace = 'iot'
    if (!Object.hasOwn(values, 'nodeType')) values.nodeType = defaultCategoryNodeType(kind)
    await this.save(model, values, 'INSERT')
    return { id, ...withoutId(values) }
  }

  async upsertCategory(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    const scalars = categoryScalars(kind, body)
    const id = scalars.id ?? legacyIdGenerator.next()
    const existing = scalars.id === undefined
      ? false
      : (await this.db.queries(model, ['id']).list({
        filters: [{ kind: 'equals', property: 'id', value: id }],
      })).length > 0
    const values: Record<string, unknown> = { id, ...scalars.values }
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
    const patch: Record<string, unknown> = { ...categoryScalars(kind, body).values }
    // 计数是**库里真的改了几行**，不是「成功就算 1」。逐条实测（`PORT=48098`）：
    //
    // | 提交 | 库里那一行在 | 结果 |
    // | --- | --- | --- |
    // | `{"id":C}` | 在 | `0` |
    // | `{"id":C}` | 不在 | `0` |
    // | `{"id":C,"name":"新名"}` | 在 | `1`（即使新名与旧名相同也是 1） |
    // | `{"id":C,"name":"新名"}` | 不在 | `0` |
    //
    // 分类这两张表**没有审计列**（`create_time` / `update_time` / `updater` 都没有），
    // 所以「只给 id」不会像产品/设备那样靠 `updateTime` 凑出一行，而是真的没有 SET。
    if (Object.keys(patch).length === 0) return 0
    return this.save(model, { id, ...patch }, 'UPDATE')
  }

  /**
   * 分类是**物理删**（那两张表连 `deleted` 列都没有），但删之前要把
   * **实体关系**按 Jimmer 的规则先处理掉 —— 两侧原来只有「删行」这一半，三处实测：
   *
   * | 场景 | JVM | 修之前 TS |
   * | --- | --- | --- |
   * | `DELETE /iot/device-category/delete?id=1`（有 14 台设备属于它） | `200 true`，`device_category_mapping` 里那 14 行**一并删掉** | `200 true`，映射 14 行**留着**（成孤儿） |
   * | `DELETE …/delete-list?ids=1&ids=2` | 同上，两张分类的映射都清 | 同上，都留着 |
   * | `DELETE /iot/product-category/delete?id=<被活产品引用>` | **`500 CannotDissociateTarget`**，一行都不删 | `200 true`，分类被删、产品 `category_id` 悬空 |
   * | 同上，但引用它的产品全是 `deleted = 1` | `200 true`，分类删掉 | 一致 |
   *
   * 两条不同的规则来自 Jimmer 的两类关联：
   *
   * - `IotDevice.categories` 是 `@ManyToMany`（中间表 `device_category_mapping`），
   *   拆多对多是**允许**的 —— Jimmer 删分类时顺手把中间行删掉。
   * - `IotProduct.category` 是 `@ManyToOne` 且**没有** `@OnDissociate`，所以 Jimmer
   *   拒绝「把子对象的目标摘掉」，抛 `CannotDissociateTarget` → 500。
   *   判据是「还有**没删**的产品指向它」：被逻辑删掉的产品不算（Jimmer 的删除过滤器
   *   把它们挡在外面，实测全删光之后分类能删掉）。
   */
  async deleteCategories(kind: 'product' | 'device', ids: readonly string[]): Promise<boolean> {
    const model = kind === 'product' ? PRODUCT_CATEGORY : DEVICE_CATEGORY
    return this.db.transaction(async (session) => {
      let affected = 0
      for (const id of ids) {
        if (kind === 'product') {
          const live = await this.db.queriesIn<Record<string, unknown>>(
            session, PRODUCT, ['id'],
          ).list({
            filters: [
              { kind: 'equals', property: 'categoryId', value: id },
              { kind: 'notEquals', property: 'deleted', value: 1 },
            ],
          })
          if (live.length > 0) {
            // 普通 `Error` → 500「服务器内部错误」，与 JVM 的 500 同状态码；
            // 英文栈（`SaveException$CannotDissociateTarget`）属于不抄进契约的实现细节。
            throw new Error(`分类 ${id} 仍被 ${live.length} 个未删除的产品引用`)
          }
        } else {
          await this.db.deletesIn(session, MAPPING).where({ categoryId: id })
        }
        affected += await this.db.deletesIn(session, model).where({ id })
      }
      return affected > 0
    })
  }

  async moveCategory(kind: 'product' | 'device', input: TreeMoveInput): Promise<boolean> {
    return this.moveTreeNode(kind === 'product' ? 'product-category' : 'device-category', input, null)
  }

  async changeParentCategory(kind: 'product' | 'device', input: TreeParentInput): Promise<boolean> {
    return this.changeParentNode(kind === 'product' ? 'product-category' : 'device-category', input, null)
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
    // 反序列化判据先跑（JVM 在业务逻辑之前）。`parsed.values` 里**没有**审计列、
    // `deleted`、`tenantId` —— 那些提交了也不写（见 `asset-body-rules.ts` 的
    // `intIgnored` / `longIgnored` / `dateTimeIgnored`）。
    const parsed = splitProductBody(body, { looseCreator: mode === 'create' })
    const user = userText(context)
    const tenantId = String(visitTenantIdOf(context) ?? 0)
    const id = parsed.id ?? legacyIdGenerator.next()
    return this.db.transaction(async (session) => {
      // `rowVisibleOf` 而不是 `rowOf`：逻辑删除的行对`UPSERT`不可见，于是它落到
      // 「新建」分支、由 `insertOrRejectUpsert()` 抛 500（与 JVM 撞主键同状态码）。
      // 用 `rowOf` 会让它落到「已存在」分支、把那一行改活 —— 见 `rowVisibleOf()` 的注释。
      const existing = mode === 'upsert' && parsed.id !== undefined
        ? await this.rowVisibleOf(session, PRODUCT, id, tenantId)
        : undefined
      const now = currentTimestamp()
      const scalars = parsed.values
      if (existing === undefined) {
        // `nodeType` 的**新建**规则与 update 不同：提交值优先，**`null` 也折成缺省值**
        // （实测 JVM：`create {"nodeType":null}` 落 `'PRODUCT'`，不是 NULL —— 库里那列
        // 是 NOT NULL，折成缺省值是实体层的处置）。所以先把它从 `scalars` 里摘掉，
        // 再按「提交值 ?? 缺省值」单独定位。摘掉的另一个必要性：`scalars` 铺在
        // `nodeType` 之后会把兜底值覆盖成 `null`。
        const values: Record<string, unknown> = {
          id,
          createTime: now,
          updateTime: now,
          updater: user,
          deleted: 0,
          tenantId,
          ...withoutKeys(scalars, ['nodeType']),
          nodeType: optionalText(scalars.nodeType) ?? 'PRODUCT',
        }
        // `create` 恒写上下文用户（提交值被覆盖）；`upsert` 新建分支用提交值，缺省不写。
        if (mode === 'create') values.creator = user
        // 更新一条**已存在**的行时才可能是「按主键 upsert 但行被逻辑删了」。
        await this.insertOrRejectUpsert(session, PRODUCT, id, values, mode, tenantId)
        await this.replaceAssociations(session, PRODUCT_ASSOCIATIONS, 'productId', id, parsed, tenantId)
        return writeView(values, id, mode === 'create', body, parsed)
      }
      // 显式 `null` 在这里**同样要折叠** —— 这条分支与 `PUT .../update` 是同一张实体、
      // 同一条 `prepareUpdate`。修之前只给 `updateProduct` 加了折叠、`upsert` 漏了：
      // `POST /iot/device/upsert {"id":D,"status":null}` 在 TS 上是 500，而 JVM 是
      // 200 且列不变（实测，对拍用例 `d.upsert.existing-status-null`）。
      const values: Record<string, unknown> = {
        id,
        updateTime: now,
        updater: user,
        ...dropNotNullNulls(scalars, PRODUCT_NOT_NULL),
      }
      await this.saveOn(session, PRODUCT, values, 'UPDATE')
      await this.replaceAssociations(session, PRODUCT_ASSOCIATIONS, 'productId', id, parsed, tenantId)
      // `upsert` **命中已有行**的回包 = **同一份 draft 视图**，与 `create` 逐键逐序一致，
      // 差别只在「哪些键出席」：`create` 恒出 `deleted` / `creator` / `creatorId`，
      // 这里只出**提交过**的。所以直接复用 `writeView()`，而不是另拼一份。
      //
      // 实测（`PORT=48098`，全字段 upsert 到已有产品）：
      // `id, name, namespace, nodeType, createTime, updateTime, updater, creator,
      //  description, remark, tenantId, authType, …(字母序)…, category, protocol,
      //  thingModels, protocols, updaterId, creatorId, categoryId, protocolId,
      //  thingModelIds, protocolIds` —— 与 `create` 的序**逐字相同**。
      //
      // 原来这里拼的是「`id` + 摊平的 `scalars` + 固定尾巴」，于是三个层面都分叉：
      // 键序（`status` / `state` 跑到 `id` 后面）、键集（`category` / `categoryId` /
      // `thingModels` 这些派生视图整个缺失）、以及 `null` 该不该出键。
      //
      // `createTime` 必须是**原值**且是 `yyyy-MM-dd HH:mm:ss` 文本 —— `rowOf()` 从 PG
      // 拿到的是 `Date`，直接塞进响应会变成 `Sat Nov 28 2026 20:45:46 GMT+0800 …`
      // （本仓 `String(Date)` 的既有形态），前端 `dayjs` 直接解析失败。
      return writeView(
        {
          id,
          ...dropNotNullNulls(scalars, PRODUCT_NOT_NULL),
          createTime: dateTimeText(existing.createTime),
          updateTime: now,
          updater: user,
          tenantId: optionalText(existing.tenantId) ?? tenantId,
        },
        id, false, body, parsed,
      )
    })
  }

  // ---------------------------------------------------------------- 设备写入

  private async writeDevice(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
    mode: 'create' | 'upsert',
  ): Promise<Record<string, unknown>> {
    const parsed = splitDeviceBody(body, { looseCreator: mode === 'create' })
    rejectProductOwnership(body)
    const user = userText(context)
    const tenantId = String(visitTenantIdOf(context) ?? 0)
    const id = parsed.id ?? legacyIdGenerator.next()
    return this.db.transaction(async (session) => {
      const existing = mode === 'upsert' && parsed.id !== undefined
        ? await this.rowVisibleOf(session, DEVICE, id, tenantId)
        : undefined
      await this.validateDeviceNameUnique(session, id, body, parsed, tenantId)
      const now = currentTimestamp()
      const scalars = parsed.values
      const categories = parsed.categories ?? []
      if (existing === undefined) {
        // 与产品新建分支同一条理（见 `writeProduct` 里那段注释）。
        const values: Record<string, unknown> = {
          id,
          createTime: now,
          updateTime: now,
          updater: user,
          deleted: 0,
          tenantId,
          ...withoutKeys(scalars, ['nodeType', 'status']),
          nodeType: optionalText(scalars.nodeType) ?? 'DEVICE',
          // 设备 `status` 缺省 **1**（JVM `BaseStatus` 的默认值）。
          //
          // 注意：这个 1 **只用于落库**。回包里 `status` 只在**提交过**时出现 ——
          // 实测 `POST …/device/upsert {"name":"un-dev-1"}` → 库里 `status = 1`，
          // 但回包**没有** `status` 键（Jimmer 的 draft 里那是「未加载」，
          // 缺省值是库/实体的，不是请求体带来的）。`create` 则不同：它回 `status: 1`。
          //
          // `status` 显式 `null` / `""` / `"null"` 也折成 `1`（实测 `:48099` 四种形状
          // 全是 200 + 库里 `status = 1`）—— 上面 `withoutKeys` 摘掉它再单独定位，
          // 是因为 `...scalars` 铺在后面会把兜底值覆盖成 `null`，而库上那列 NOT NULL，
          // 症状是 500。
          status: scalars.status ?? 1,
        }
        if (mode === 'create') values.creator = user
        await this.insertOrRejectUpsert(session, DEVICE, id, values, mode, tenantId)
        if (parsed.hasCategories) await this.replaceCategories(session, id, categories, tenantId)
        await this.replaceAssociations(session, DEVICE_ASSOCIATIONS, 'deviceId', id, parsed, tenantId)
        return deviceWriteView(values, id, mode === 'create', body, categories, user, parsed)
      }
      // 与产品 `upsert` 已有行分支同一条理（见 `writeProduct` 里那段注释）：
      // `{"id":D,"status":null}` 在 JVM 是「列不变」，不是「把 not-null 列写 NULL」。
      const values: Record<string, unknown> = {
        id,
        updateTime: now,
        updater: user,
        ...dropNotNullNulls(scalars, DEVICE_NOT_NULL),
      }
      await this.saveOn(session, DEVICE, values, 'UPDATE')
      if (parsed.hasCategories) await this.replaceCategories(session, id, categories, tenantId)
      await this.replaceAssociations(session, DEVICE_ASSOCIATIONS, 'deviceId', id, parsed, tenantId)
      // 与产品 `upsert` 已有行同一处置：复用 `deviceWriteView()`（同一份 draft 视图）。
      // 实测全字段 upsert 到已有设备，JVM 的键序与 `create` 逐字相同，只是
      // `status` / `creator` / `deleted` 这些「缺省值来自实体」的键按提交与否决定出席。
      return deviceWriteView(
        {
          id,
          ...dropNotNullNulls(scalars, DEVICE_NOT_NULL),
          createTime: dateTimeText(existing.createTime),
          updateTime: now,
          updater: user,
          tenantId: optionalText(existing.tenantId) ?? tenantId,
        },
        id, false, body, categories, user, parsed,
      )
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
    parsed: AssetBodyValues,
    tenantId: string | null = null,
  ): Promise<void> {
    const creating = parsed.id === undefined
    const submittedName = optionalText(body.name)
    const submittedCategories = hasCategories(body) ? categoryIdsOf(body) : undefined
    let name = submittedName
    let categories = submittedCategories
    if ((name === undefined || categories === undefined) && id !== '') {
      const current = await this.rowVisibleOf(session, DEVICE, id, tenantId)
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
          ...tenantFilter(tenantId),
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
  private async moveTreeNode(kind: TreeTarget, input: TreeMoveInput, tenantId: string | null): Promise<boolean> {
    if (!DROP_TYPES.includes(input.dropType)) {
      throw platformError('validation', `不支持的树节点放置方式：${input.dropType}`)
    }
    if (input.sourceId === input.targetId) {
      throw platformError('validation', '不能把节点移动到自身')
    }
    return this.db.transaction(async (session) => {
      if (input.dropType === 'inner') {
        await this.changeParentOn(session, kind, input.sourceId, input.targetId, tenantId)
      } else {
        await this.reorderOn(session, kind, input, tenantId)
      }
      return true
    })
  }

  /**
   * `PUT …/change-parent`。
   *
   * `parentId: null` 是合法入参：删掉源节点的入边（挂到根），实测回 `200 true`。
   */
  private async changeParentNode(
    kind: TreeTarget,
    input: TreeParentInput,
    tenantId: string | null,
  ): Promise<boolean> {
    return this.db.transaction(async (session) => {
      await this.changeParentOn(session, kind, input.nodeId, input.parentId ?? null, tenantId)
      return true
    })
  }

  /**
   * 改父级（Kotlin `changeParentInternal`）。
   *
   * 六步，次序不可换：
   *
   * 1. 取当前租户可见节点（产品/设备按 `tenant_id`，分类表没有租户列）；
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
    tenantId: string | null,
  ): Promise<void> {
    const nodes = await this.nodesOf(session, kind, tenantId)
    const source = nodes.find((node) => node.id === sourceId)
    if (source === undefined) throw platformError('validation', `源节点不存在：${sourceId}`)
    const target = targetId === null ? undefined : nodes.find((node) => node.id === targetId)
    if (targetId !== null && target === undefined) {
      throw platformError('validation', `目标节点不存在：${targetId}`)
    }
    if (target !== undefined && source.namespace !== target.namespace) {
      throw platformError('validation', '图节点必须属于同一命名空间')
    }
    const relations = await this.treeRelationsOf(session, source.namespace, nodes)
    const graphVersion = relations.reduce((max, row) => Math.max(max, row.graphVersion), 0) || DEFAULT_GRAPH_VERSION
    if (target !== undefined && createsCycle(relations, graphVersion, sourceId, target.id)) {
      throw platformError('validation', '不能把节点移动到自己的子节点下')
    }
    await this.deleteIncomingRelations(session, sourceId, graphVersion, nodes)
    if (target === undefined) return
    // `base_node_relation.id` 在两种方言上都有默认值（PG `nextval`、SQLite
    // AUTOINCREMENT），所以不写。`slot` / `sort` 同样有默认值。
    //
    // **`create_time` 与 `update_time` 都要显式写**：库里 `create_time` 有 `now()`
    // 默认值、`update_time` **没有**默认值（可空）。只靠默认值的话，这一行是
    // `update_time = NULL`，而 JVM 那一行两位都是现在 —— 写侧对拍把它逐字节看见了
    // （`<ID>|<NOW>|<NOW>|<NULL>|1|…` vs `<ID>|<NOW>|<NULL>|<NULL>|1|…`）。
    // 「新插一行，更新时间等于创建时间」是 `BaseUpdateTime` 的语义，不是可选优化。
    const now = currentTimestamp()
    await this.db.insertsIn(session, RELATION).values({
      graphId: null,
      graphVersion,
      fromNodeId: target.id,
      toNodeId: sourceId,
      relation: TREE_RELATION,
      createTime: now,
      updateTime: now,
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
  private async reorderOn(
    session: OrmSession,
    kind: TreeTarget,
    input: TreeMoveInput,
    tenantId: string | null,
  ): Promise<void> {
    if (!isSortable(kind)) throw platformError('validation', '当前图节点未配置排序字段')
    const nodes = await this.nodesOf(session, kind, tenantId)
    const source = nodes.find((node) => node.id === input.sourceId)
    if (source === undefined) throw platformError('validation', `源节点不存在：${input.sourceId}`)
    const target = nodes.find((node) => node.id === input.targetId)
    if (target === undefined) throw platformError('validation', `目标节点不存在：${input.targetId}`)
    if (source.namespace !== target.namespace) {
      throw platformError('validation', '图节点必须属于同一命名空间')
    }
    const relations = await this.treeRelationsOf(session, source.namespace, nodes)
    const graphVersion = relations.reduce((max, row) => Math.max(max, row.graphVersion), 0) || DEFAULT_GRAPH_VERSION
    const current = relations.filter((row) => row.graphVersion === graphVersion)
    const incomingOfId = new Map<string, string>()
    for (const row of current) incomingOfId.set(row.toNodeId, row.fromNodeId)
    const targetParentId = incomingOfId.get(target.id) ?? null

    await this.changeParentOn(session, kind, source.id, targetParentId, tenantId)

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

  /** 当前租户可见节点；分类表没有租户列，产品与设备按 `tenant_id` 过滤。 */
  private async nodesOf(
    session: OrmSession,
    kind: TreeTarget,
    tenantId: string | null,
  ): Promise<readonly TreeNode[]> {
    const sortable = isSortable(kind)
    const filters: FieldFilter[] = kind === 'product' || kind === 'device'
      ? [...NOT_DELETED_FILTERS, ...tenantFilter(tenantId)]
      : []
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      tableOf(kind),
      sortable ? ['id', 'name', 'namespace', 'sort'] : ['id', 'name', 'namespace'],
    ).list({
      filters,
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

  /** 当前可见节点之间、某命名空间的 `contains` 边（`graph_id IS NULL`）。 */
  private async treeRelationsOf(
    session: OrmSession,
    namespace: string | undefined,
    nodes: readonly TreeNode[],
  ): Promise<readonly TreeRelation[]> {
    void namespace
    const nodeIds = nodes.map((node) => node.id)
    if (nodeIds.length === 0) return []
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      RELATION,
      ['id', 'graphVersion', 'fromNodeId', 'toNodeId'],
    ).list({
      filters: [
        { kind: 'equals', property: 'relation', value: TREE_RELATION },
        // `graphId` 缺省只认默认图，与读侧 `relations()` 同一判据。
        { kind: 'isNull', property: 'graphId' },
        { kind: 'oneOf', property: 'fromNodeId', value: nodeIds },
        { kind: 'oneOf', property: 'toNodeId', value: nodeIds },
      ],
      orders: [{ property: 'graphVersion', direction: 'desc' }, { property: 'id', direction: 'asc' }],
    })
    const visible = new Set(nodeIds)
    return rows
      .map((row) => ({
        graphVersion: optionalInt(row.graphVersion) ?? DEFAULT_GRAPH_VERSION,
        fromNodeId: String(row.fromNodeId),
        toNodeId: String(row.toNodeId),
      }))
      .filter((row) => visible.has(row.fromNodeId) && visible.has(row.toNodeId))
  }

  /**
   * 删源节点的入边。
   *
   * 先只从当前租户可见端点之间的边里选入边，再按关系 ID 删除。这样既避开
   * `where({graphId: null})` 的 `= NULL` 陷阱，也不会删除另一租户的父边。
   */
  private async deleteIncomingRelations(
    session: OrmSession,
    sourceId: string,
    graphVersion: number,
    nodes: readonly TreeNode[],
  ): Promise<void> {
    const relations = await this.treeRelationsOf(session, undefined, nodes)
    const incoming = relations.filter((relation) =>
      relation.graphVersion === graphVersion && relation.toNodeId === sourceId)
    if (incoming.length === 0) return
    const style = this.db.connection().placeholder
    const ids = incoming.map((relation) => relation.fromNodeId)
    await session.query(
      'delete from base_node_relation'
      + ` where graph_id is null and graph_version = ${placeholderOf(style, 1)}`
      + ` and to_node_id = ${placeholderOf(style, 2)} and relation = ${placeholderOf(style, 3)}`
      + ` and from_node_id in (${ids.map((_, index) => placeholderOf(style, index + 4)).join(', ')})`,
      [graphVersion, sourceId, TREE_RELATION, ...ids],
    )
  }

  private async save(model: string, values: Record<string, unknown>, mode: 'INSERT' | 'UPDATE'): Promise<number> {
    return await this.db.transaction(async (session) => this.saveOn(session, model, values, mode))
  }

  // ---------------------------------------------------------------- 写库工具

  /** 一行的 `id` / `createTime` / `tenantId` / `name`（够判断存在性与回包）。 */
  private async rowOf(
    session: OrmSession,
    model: string,
    id: string,
    tenantId: string | null = null,
  ): Promise<Record<string, unknown> | undefined> {
    const rows = await this.db.queriesIn<Record<string, unknown>>(
      session,
      model,
      ['id', 'createTime', 'tenantId', 'name', 'deleted'],
    ).list({
      filters: [
        { kind: 'equals', property: 'id', value: id },
        ...tenantFilter(tenantId),
      ],
    })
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
    tenantId: string | null,
  ): Promise<void> {
    if (mode === 'upsert') {
      const existing = await this.rowOf(session, model, id)
      if (existing !== undefined
        && optionalInt(existing.deleted) === 1
        && tenantMatches(existing.tenantId, tenantId)) {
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

  /**
   * `addressed` 一行 + 若干关联集合（Kotlin 的 `save(draft)` 会把未加载的集合当成
   * 「不动」，已加载的当成「以提交的为准」）。
   *
   * 回包计数：只有**真的变了**的关联才计入（`1 + 新增 + 删除`）。实测
   * `{id, thingModels:[3001]}`（原 0 条）→ `2`；重复提交同值 → `1`。
   */
  /**
   * 「这一行在业务上还看得见吗」—— 逻辑删除的**唯一**判据，写侧每一处都要先过它。
   *
   * ## 为什么必须有这一道，且只能有这一份
   *
   * Jimmer 给每一条实体读写自动补 `@LogicalDeleted("1")`（`deleted <> 1`），所以
   * JVM 上的 `UPDATE_ONLY` / `UPSERT` 都**看不见**已删除的行 —— 那三条路径各自
   * 落到不同的结果，而都不是「改掉它」：
   *
   * | 路径 | JVM | 修前 TS |
   * | --- | --- | --- |
   * | `update` 命中已删行 | `0`（不动库）| `1`，真的把那一行改了 |
   * | `upsert` 命中已删行 | `500`（`Cannot execute the DML statement`，撞主键）| `200` 且改掉 |
   * | `create` 复用已删行的主键 | `200` 并**改写**那一行（Jimmer 走 INSERT，库上没冲突）| 同左，这一条是对的 |
   *
   * `create` 那一行不是笔误：`POST /iot/product/create {"id": <已删行主键>}` 在 JVM 上
   * 是 200，回包里 `deleted` 变成 `0`。所以「已删除」这件事**不能**在 `save` 层做
   * 全局拦截 —— 三条路径的答案不同，只能由调用点各自判。
   *
   * ## 与 `system-contract-crud` 的 `existingOf()` 是同一形态的第四次
   *
   * 那边把判据写在 `existingOf()` 里（`deleted` 必须在 `selects()` 的投影列里，
   * 否则 `row[deleted]` 恒 `undefined`、判据恒假）。本包原来是**根本没有**这道判据：
   * `rowOf()` 已经读了 `deleted`，但 `writeProduct` / `writeDevice` 拿到 `existing`
   * 就直接走「已存在」分支，把那一列丢掉了。
   *
   * `deleted` 不在 `PRODUCT_TEXT` / `DEVICE_TEXT` 里（客户端提交不了它），所以
   * 「已删除的行被 update」这个缺陷在回包里**看不出来** —— 只有对着库查才看得见。
   */
  private async rowVisibleOf(
    session: OrmSession,
    model: string,
    id: string,
    tenantId: string | null = null,
  ): Promise<Record<string, unknown> | undefined> {
    const row = await this.rowOf(session, model, id, tenantId)
    // `deleted` 可能是 PG 的 `integer` 或 sql.js 的 `number`，统一走 `optionalInt`。
    return row !== undefined && optionalInt(row.deleted) !== 1 ? row : undefined
  }

  private async applyUpdate(
    session: OrmSession,
    model: string,
    id: string,
    patch: Record<string, unknown>,
    audit: Record<string, unknown>,
    tenantId: string | null = null,
  ): Promise<number> {
    // 已逻辑删除的行对 `UPDATE_ONLY` 不可见（JVM 的 `@LogicalDeleted` 自动补
    // `deleted <> 1`），于是命中 0 行、回 `0`、库不动。判在拼 SQL 之前，让
    // 「不可见」与「不存在」走同一条出口 —— 两者回的都是 `0`。
    if (await this.rowVisibleOf(session, model, id, tenantId) === undefined) {
      return 0
    }
    const values = { id, ...audit, ...patch }
    // 产品 / 设备**没有**这一档 400：它们有审计列，`updateTime` 与 `updater` 恒被写，
    // 所以「只给 id」也是合法的一次写 —— JVM 上回 `0`（`SaveException` 的计数是
    // 「库里真的改了几行」，而改的是同一份 `update_time`… 见下）。
    //
    // 实测（`:48099`）：`PUT /iot/product/update {"id":P}` → `200 {"data":0}`，
    // 而 `PUT /iot/product-category/update {"id":C}` → 同样 `200 {"data":0}` ——
    // 分类那边是因为**真的没有 SET**，产品这边是因为 Jimmer 把「无变更」判成 0 行。
    // 两条形状相同、成因不同，所以分类那条仍保留 400（它没有可写的审计列）。
    void patch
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
    parsed: AssetBodyValues,
    tenantId: string | null,
    ownerAlreadyVisible = false,
  ): Promise<number> {
    if (!ownerAlreadyVisible
      && await this.rowVisibleOf(session, ownerModelOf(ownerProperty), ownerId, tenantId) === undefined) {
      return 0
    }
    let changed = 0
    for (const [property, model] of Object.entries(associations)) {
      const ids = parsed[property as 'thingModels' | 'protocols']
      if (ids === undefined) continue
      const existing = await this.db.selectsIn(session, model, [ownerProperty, targetPropertyOf(model)])
        .whereIn(ownerProperty, [ownerId])
      const current = new Set(existing.map((row) => String(row[targetPropertyOf(model)])))
      const wanted = new Set(ids)
      const added = [...wanted].filter((id) => !current.has(id))
      const removed = [...current].filter((id) => !wanted.has(id))
      if (removed.length > 0) {
        // `whereIn(属性, IN 的取值, 等值 AND)`：**IN 的取值是被删掉的那几个目标 id**，
        // 等值条件是属主。第一版把两者写反了（IN 一个属主 + 等值目标），于是
        // 「删多个」时第三个参数只能传 `undefined`，`sql.js`/PG 都拒收这个占位符值，
        // 异常被 `.catch(() => 0)` 吞掉 —— 症状是 200 + `data` 里的条数照样算了删除数，
        // 但库里那几行**一行没删**。实测（`:48201` 对 `:48098`，产品挂 3 个物模型后只留 1 个）：
        // JVM 剩 1 行，修前 TS 剩 3 行，两侧回包都是 `{"data":3}`。
        // 同仓另外三处关联删除（`contract-write` / `user-write` / `role-write`）本来就是
        // 这个顺序，只有这里写反。
        await this.db.deletesIn(session, model)
          .whereIn(targetPropertyOf(model), removed, { [ownerProperty]: ownerId })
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
  private async replaceCategories(
    session: OrmSession,
    deviceId: string,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<number> {
    if (await this.rowVisibleOf(session, DEVICE, deviceId, tenantId) === undefined) {
      return 0
    }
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

/** 产品 / 设备的租户过滤（无租户上下文时不过滤）。 */
function tenantFilter(tenantId: string | null): readonly FieldFilter[] {
  return tenantId === null
    ? []
    : [{ kind: 'equals', property: 'tenantId', value: String(tenantId) }]
}

/** 条件端口 `where()` 的租户片段（租户为空时为空对象）。 */
function tenantFilterValue(tenantId: string | null): Readonly<Record<string, unknown>> {
  return tenantId === null ? {} : { tenantId: String(tenantId) }
}

/** 数据库里的行是否属于本次访问租户。 */
function tenantMatches(value: unknown, tenantId: string | null): boolean {
  return tenantId === null || optionalText(value) === String(tenantId)
}

/** 关联表的属主属性名对应哪个模型。 */
function ownerModelOf(ownerProperty: string): string {
  return ownerProperty === 'productId' ? PRODUCT : DEVICE
}

/** `deleted <> 1` 的统一条件形状（读侧已有的 `NOT_DELETED` 不导出）。 */
const NOT_DELETED_FILTERS: readonly FieldFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]

/** 一条 `contains` 边。 */
interface TreeRelation {
  readonly graphVersion: number
  readonly fromNodeId: string
  readonly toNodeId: string
}

/**
 * 四组节点里**只有产品分类**有 `sort` 列 —— `iot_product` / `iot_device` /
 * `iot_device_category` 都没有（`information_schema.columns` 实测）。
 *
 * 逐条实测（`PORT=48098`，同一份 `{"sourceId":…,"targetId":…,"dropType":"after"}`）：
 *
 * | 端点 | 结果 |
 * | --- | --- |
 * | `PUT /iot/product/move` | `400 当前图节点未配置排序字段` |
 * | `PUT /iot/device/move` | 同上 |
 * | `PUT /iot/device-category/move` | 同上 |
 * | `PUT /iot/product-category/move` | 走重排 |
 *
 * 误把 `product` 当可排序的后果不是文案差异：`nodesOf()` 会去查不存在的 `sort` 列，
 * `@ts-grm/sql` 在渲染 `ORDER BY` 时抛 `undefined is not an object`，于是
 * `PUT /iot/product/change-parent`（它也要 `nodesOf()`）从 **400 目标节点不存在**
 * 变成 **500 服务器内部错误** —— 写侧对拍里 `p.change-parent` 就是这么红的。
 */
export function isSortable(kind: TreeTarget): boolean {
  return kind === 'product-category'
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
 * `update` / `upsert`（已有行）上**非空列收到显式 `null` 时的折叠**。
 *
 * Jimmer 对非空属性收到 JSON `null` 时不会标记「已加载」，于是 `prepareUpdate`
 * 看不见它 —— 与部门写侧那一轮（台账 R3.45「UPDATE 阶段的 `null` 折叠」）同一条规则。
 * 逐条实测（`PORT=48098`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `PUT /iot/device/update {"id":D,"status":null}` | `200 {"data":1}`，库里 `status` 不变 |
 * | `PUT /iot/product/update {"id":P,"name":null}` | `200 {"data":1}`，库里 `name` 不变 |
 *
 * 判据是**实体接口上的非空属性**，不是「列上有 NOT NULL」：`iot_product.name` 在库里
 * 可空，但 `IotProduct` 的 `name` 来自 `BaseNode`，那一层是 `val name: String?` ——
 * 所以它**会**被显式 `null` 改掉（实测 `create {"name":null}` 落 NULL）。
 */
export const PRODUCT_NOT_NULL: ReadonlySet<string> = new Set(['nodeType'])
export const DEVICE_NOT_NULL: ReadonlySet<string> = new Set(['nodeType', 'status'])

/**
 * 把 {@link PRODUCT_NOT_NULL} / {@link DEVICE_NOT_NULL} 里那些**显式 `null`** 的键摘掉。
 *
 * 只在 `update` / `upsert`（已有行）用：`create` 上显式 `null` 就是「不能为空」，
 * 那一条由库上的 `NOT NULL` 约束抛（JVM 也一样）。
 */
export function dropNotNullNulls(
  values: Record<string, unknown>,
  notNull: ReadonlySet<string>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value === null && notNull.has(key)) continue
    result[key] = value
  }
  return result
}

/**
 * 可写列过滤（产品）。
 *
 * 判据的**全部**在 {@link readAssetBody}（`asset-body-rules.ts`）里：它按
 * `Object.entries()` 的文档顺序逐键过一遍 Jackson 的反序列化规则，形状错就地 400。
 * 这里只做「让这一列进库」的收尾 —— 也就是说本函数不再承担判据职责，
 * 只是把 `values` 交出去。
 *
 * ## 为什么必须挪走（缺陷现场）
 *
 * 上一版这里是「按白名单挑键 + `String(value)`」：白名单外的键直接当没提交。
 * 于是 `createTime` / `updateTime` / `deleted` / `tenantId` / `updaterId` 这些
 * **不在白名单**里的列，提交任何垃圾值都是 200 静默忽略（192 个格子实测），
 * 而 JVM 在反序列化阶段就 400 了。
 *
 * 同一个函数里还有三处「同一个名字两种语义」，现在都由字段表显式声明：
 * 产品的 `config` 是 `String`（对象 400）、设备的 `config` 是 `jsonb`（对象 200）、
 * 设备的 `displayConfig` 是 `jsonb` 或「能 parse 的 JSON 文本」。
 */
export function productPatch(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return splitProductBody(body).values
}

/**
 * 产品请求体 → 值 + 关联集合。
 *
 * `create` 传 `{looseCreator: true}`：那条路径的 `creator` 由 DraftInterceptor 覆盖，
 * Jimmer 不构造目标实体，所以 `{"creator":{}}` 在 JVM 上是 200 —— 见
 * `asset-body-rules.ts` 的 `ReadAssetOptions.looseCreator`。
 */
export function splitProductBody(
  body: Readonly<Record<string, unknown>>,
  options?: ReadAssetOptions,
): AssetBodyValues {
  return readAssetBody(PRODUCT_FIELDS, body, options)
}

/**
 * 可写列过滤（设备）。`deviceKey` **在**里面。
 *
 * 与 {@link productPatch} 同一条处置：判据全在 {@link readAssetBody}。
 *
 * ## 修掉的四处静默丢字段
 *
 * 1. `onlineTime` / `offlineTime` / `activeTime`：`iot_device` 三列可写，JVM 的
 *    `create` / `update` 都收（实测 `create` 提交它们落库、回包也出），
 *    而 TS 上一版连白名单都没有 —— **提交了等于没提交**。
 * 2. `installDate`：上一版是 `optionalText(body.installDate)?.slice(0, 10)`，
 *    于是 `12345`（epochDay，JVM 落 `2003-10-20`）被切成 `'12345'` 再进 `date` 列
 *    → 500；`''` 也 500（`''` 不是合法日期文本）。现在走 `legacyBodyLocalDate()`。
 * 3. `latitude` / `longitude` 用 `Decimal`（`BigDecimal`）判据、`ratedCurrent` /
 *    `topologyLimitCurrent` 用 `Double` 判据 —— 上一版两者都走 `numberOf()`，
 *    而 `"NaN"` 在前者是 400、在后者是 200。
 * 4. `config` / `displayConfig` 的两套 JSON 判据（见 `DEVICE_JSON`）。
 */
export function devicePatch(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return splitDeviceBody(body).values
}

/** 设备请求体 → 值 + 关联集合 + 分类集合（`options` 同 {@link splitProductBody}）。 */
export function splitDeviceBody(
  body: Readonly<Record<string, unknown>>,
  options?: ReadAssetOptions,
): AssetBodyValues {
  return readAssetBody(DEVICE_FIELDS, body, options)
}

/**
 * 一个设备 JSONB 列的入库文本。判据见 {@link DEVICE_JSON} 那张表。
 *
 * **绝不 `String(value)`** —— 后者给 `"[object Object]"`，正是缺陷 11 那条
 * （`iot-assembly` 的 `configuration` 列）的同一个坏法。所以对象一律 `JSON.stringify`，
 * 认不出的形状一律抛 400，没有「静默转成某个字符串」的第三条路。
 *
 * `undefined`（键存在但值为 `undefined`）按 `null` 处理 —— 与 `textOrNull()` 同判据，
 * 因为 JSON 里没有 `undefined`，走到这里的只可能是 JS 调用方。
 */
function jsonColumnTextOf(key: 'config' | 'displayConfig', value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    // `config` 连「JSON 对象文本」都不收（实测 `config='{}'` 也是 400），
    // 所以这里必须抛，不能落。`displayConfig` 反而认这个形状 —— 但仅限
    // 「能 parse 成对象」的那些，空串 / `'null'` / `'abc'` / `'[1,2]'` 在 JVM 上
    // 是两条不同的 400 文案，这里统一成一条（文案不作逐字承诺）。
    if (key === 'config') {
      throw platformError('validation', '请求参数 config 必须是对象')
    }
    const parsed = parseJsonObject(value)
    if (parsed === undefined) throw platformError('validation', '请求参数 displayConfig 必须是对象')
    return value
  }
  if (typeof value === 'object' && !Array.isArray(value)) return stringifyJsonPreservingNumbers(value)
  // 数组与标量：JVM 两列都 400（`config` 是 `Cannot deserialize ... from Array`，
  // `displayConfig` 是 `设备展示配置必须是 JSON 对象`）。TS 侧只保证「也是 400」。
  throw platformError('validation', `请求参数 ${key} 必须是对象`)
}

/** 一段文本 → 对象；空白串 / `'null'` / 解析失败 / 不是对象 都给 `undefined`。 */
function parseJsonObject(text: string): Readonly<Record<string, unknown>> | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  return parsed as Readonly<Record<string, unknown>>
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

/**
 * 设备的分类集合入参：`categoryIds`（标量数组）与 `categories`（对象数组）是
 * **同一个 `@ManyToMany` 的两条 JSON 路径**，与 `thingModels` / `protocols` 同一套规则。
 *
 * 逐条实测（`PORT=48098`）：
 *
 * ```
 * {"categoryIds":["962000003200"]}          → categories/categoryIds 都回，映射 1 行
 * {"categories":[{"id":"962000003200"}]}    → 同上（映射也写了 1 行）
 * {"categories":[{"name":"x"}]}             → 500 NeitherIdNorKey
 * {"categoryIds":[]}                        → "categories":[],"categoryIds":[]
 * ```
 *
 * 两者都给时 `categoryIds` 赢（它是更「扁平」的那条路径）。
 */
export function categoryIdsOf(body: Readonly<Record<string, unknown>>): readonly string[] {
  if (Object.hasOwn(body, 'categoryIds')) {
    const value = body.categoryIds
    if (value === null) return []
    if (!Array.isArray(value)) throw platformError('validation', '请求体格式错误')
    return value.map((item, index) => {
      // 请求体解析层的旁表（见 `parseJsonPreservingIntegers`）：19 位编号必须
      // 用原文，退回 `number` 会指向另一行。按 **(数组, 下标)** 查。
      const exact = exactIntegerTextAt(value, index)
      if (exact !== undefined) return exact
      if (typeof item === 'number' && Number.isFinite(item)) return String(Math.trunc(item))
      if (typeof item === 'string' && item.length > 0) return item
      throw platformError('validation', '请求体格式错误')
    })
  }
  if (Object.hasOwn(body, 'categories')) {
    const value = body.categories
    if (value === null) return []
    if (!Array.isArray(value)) throw platformError('validation', '请求体格式错误')
    return value.map((item) => {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        throw platformError('validation', '请求体格式错误')
      }
      const id = bodyId(item as Readonly<Record<string, unknown>>)
      if (id === undefined) throw platformError('validation', '请求体格式错误')
      return id
    })
  }
  return []
}

/**
 * 分类请求体 → 值 + 主键（三个分类写端点共用）。
 *
 * `sort` 只对**产品分类**可写：设备分类提交 `sort` 在 JVM 上是 **200 且忽略**
 * （实测八种垃圾值全 200），所以那张字段表里没有它 —— 「提交了也不写、也不报错」
 * 正是 JVM 的行为，不是遗漏。
 */
function categoryScalars(
  kind: 'product' | 'device',
  body: Readonly<Record<string, unknown>>,
): AssetBodyValues {
  return readAssetBody(kind === 'product' ? PRODUCT_CATEGORY_FIELDS : CATEGORY_FIELDS, body)
}

/** 设备分类集合「提交过没有」——`categoryIds` 与 `categories` 任一条路径都算。 */
export function hasCategories(body: Readonly<Record<string, unknown>>): boolean {
  return Object.hasOwn(body, 'categoryIds') || Object.hasOwn(body, 'categories')
}

/**
 * `creator` 列的可写性：**`update` / `upsert`（已有行）会写，`create` / `upsert`（新建）不写**。
 *
 * 这一条与部门写侧那一轮（台账 R3.45）的结论一致，但**产品/设备有一处不同**：
 * `create` 上提交 `{"creator":{"id":777}}` 会被上下文覆盖成 `1`（不是「写 777」）。
 * 逐条实测（`PORT=48098`）：
 *
 * | 端点 | `{"creator":{"id":777}}` | `{"creator":null}` |
 * | --- | --- | --- |
 * | `POST /iot/{product,device}/create` | 落 `1`（上下文） | 落 `1` |
 * | `PUT  …/update` | 落 `777` | 落 `NULL` |
 * | `POST …/upsert`（已有行） | 落 `777` | 落 `NULL` |
 * | `POST …/upsert`（新建） | 落 `777` | 落 `NULL` |
 *
 * `creatorId` 是同一个 id 视图的扁平写法（Jackson 的两条路径指向同一属性，
 * 后出现的赢 —— 本仓 `bodyId()` 已经按「扁平优先」处理过）。
 */
export function creatorOf(body: Readonly<Record<string, unknown>>): string | null | undefined {
  if (Object.hasOwn(body, 'creator')) {
    const value = body.creator
    if (value === null) return null
    if (typeof value === 'object' && !Array.isArray(value)) {
      return bodyId(value as Readonly<Record<string, unknown>>) ?? null
    }
    return null
  }
  if (Object.hasOwn(body, 'creatorId')) {
    const id = legacyBodyLong(body, 'creatorId')
    return id === undefined || id === null ? null : String(id)
  }
  return undefined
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

/** 摘掉若干个键（**不判值**）。用于「这一列由调用方单独定位、不能跟着整批铺开」的情形。 */
function withoutKeys(
  values: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const skip = new Set(keys)
  return Object.fromEntries(Object.entries(values).filter(([key]) => !skip.has(key)))
}

/** 去掉 `id` 之后的可写值（回包用；`id` 由调用方拼在第一位）。 */
function withoutId(values: Record<string, unknown>): Record<string, unknown> {
  return clean(Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'id')))
}

/**
 * 这个值是不是「结构化」的（对象 / 数组）。
 *
 * 用来把「传了对象进字符串列」从 `String(value)` 的静默 `"[object Object]"`
 * 变成一个明确的 400。判据只挡对象与数组：`null` / `undefined` / 标量照常走
 * `textOrNull()`（数字进字符串列 JVM 是 400，但那条不在这轮范围里，见台账）。
 */
function isStructured(value: unknown): boolean {
  return typeof value === 'object' && value !== null
}

/** 可空文本，写 `null` 口径（见 `@zjarlin/scalar-kit` 的 `optionalText`）。 */
const textOrNull = optionalTextOf

/** 可空文本，键缺失口径（见 `@zjarlin/scalar-kit` 的 `optionalTextOrUndefined`）。 */
const optionalText = optionalTextOrUndefined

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

/**
 * `update` / `move` / `change-parent` 的主键。
 *
 * **没有主键时抛普通 `Error` → 500 `服务器内部错误`**，不是 400。
 *
 * 判据是 JVM 的行为：`PUT /iot/product/update {"name":"x"}` 抛
 * `SaveException$NeitherIdNorKey`（Jimmer 的 `UPDATE_ONLY` 需要 id），经 `StatusPages`
 * 变成 **500** 英文栈。本仓把英文栈归一成中文 500 —— 与部门 / 岗位 / 角色那三处
 * 同一处置（台账 R3.45 与 R3.47 的「有意偏离」第 1 条）。
 *
 * 写成 400 会把「客户端少传 id」和「提交了非法 id」两件事合并成同一个状态码，
 * 而 JVM 上它们是 500 / 400 —— 那是**状态码**层面的分叉，不是文案分叉。
 */
export function requireId(body: Readonly<Record<string, unknown>>): string {
  const id = bodyId(body)
  if (id === undefined) throw new Error('更新时缺少主键，无法执行 UPDATE_ONLY')
  return id
}

function userText(context: HttpContext): string {
  return String(userIdOf(context) ?? 1)
}

function defaultCategoryNodeType(kind: 'product' | 'device'): string {
  return kind === 'product' ? 'PRODUCT_CATEGORY' : 'DEVICE_CATEGORY'
}

/**
 * `create` / `upsert`（新建分支）的回包 = **`IotProduct` 的 `draft` 视图**。
 *
 * 键的**出席**规则不是「有值就出」，而是 Jackson 的那两条：
 *
 * | 请求体里的样子 | 回包里 |
 * | --- | --- |
 * | 没提交 | **不出**这个键 |
 * | 提交了 `null` | 文本列 / `int` 列**不出**（Jimmer 的 draft 里那是「未加载」）；`categoryId` / `protocolId` 这种 `Long?` 的 id 视图**出键且为 `null`** |
 * | 提交了值 | 出，值原样 |
 *
 * 逐条实测（`PORT=48098`，租户 2002）：
 *
 * ```
 * {"name":"s1"}                        → 无 image / remark / categoryId
 * {"name":"s2","image":null}           → 仍无 image
 * {"name":"s4","categoryId":null}      → "categoryId":null,"protocolId":null
 * {"name":"n6","createTime":"2001-…"}  → createTime 是**服务端墙钟**（请求体这一位不生效）
 * {"name":"n7","thingModels":[]}       → "thingModels":[],…,"thingModelIds":[]
 * ```
 *
 * ## 键**序**也是契约（与 `graph-key-order.test.ts` 同一理由）
 *
 * 顺序是 Kotlin 实体声明的展开序，不是列序：
 *
 * ```
 * id, name, namespace, nodeType, createTime, updateTime, updater, creator, deleted,
 * description, remark, tenantId,
 * authType, config, dataFormat, icon, image, manufacturer, model, netType, productKey,
 * state, useScenarios,                                  ← 这一段是**字母序**
 * category, protocol,                                   ← 两个 @ManyToOne 的 id 视图
 * thingModels, protocols,                               ← 两个 @ManyToMany
 * updaterId, creatorId, categoryId, protocolId,         ← 审计 + 两个扁平 id 视图
 * thingModelIds, protocolIds,                           ← 两个集合的扁平 id 视图
 * ```
 *
 * 中段那一截既不是列序也不是我们最初写的书写序（`state` 在 `authType` 前），
 * 而是**按属性名字母序**：`authType < config < dataFormat < icon < image <
 * manufacturer < model < netType < productKey < state < useScenarios`。
 * 这是 Jimmer 生成 DTO 时 `@JsonPropertyOrder` 缺席、Jackson 退回「声明序」的结果，
 * 而声明序来自 Kotlin 数据类的参数序 —— 属性多起来就与字母序无法区分。
 * 实测两次（全字段 + 逐字段加）确认：**只有把这一段按字母序排才能逐字节相同**。
 *
 * 两个集合的 id 视图（`thingModelIds` / `protocolIds`）排在**最后**，不是紧跟各自的
 * 集合 —— 这一条是写侧对拍发现「`thingModels` 与 `updaterId` 之间少了 `protocols`」时才查出来的。
 */
export function writeView(
  values: Record<string, unknown>,
  id: string,
  creator: boolean,
  body: Readonly<Record<string, unknown>>,
  parsed?: AssetBodyValues,
): Record<string, unknown> {
  const result: Record<string, unknown> = { id }
  for (const key of [
    'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'updater', 'creator',
    'deleted', 'description', 'remark', 'tenantId',
  ] as const) {
    // `deleted` 有两套来源：`create`（含 `upsert` 新建）落库恒 `0`、回包也是 `0`；
    // `upsert` **命中已有行**时库里**不写**（`update` 分支的白名单里没有它），但回包
    // 会显示**提交值**（实测：`{"id":P,"deleted":1}` → 回 `"deleted":1`、库里仍是 0）。
    // 这一条只能靠 body 判，不能靠 values —— 修之前它整段缺席（只在 `create` 里被
    // `values.deleted = 0` 喂到）。
    if (key === 'deleted' && !Object.hasOwn(values, 'deleted') && Object.hasOwn(body, 'deleted')) {
      // 显示**归一后**的值（`"1"` → `1`、`1.9` → `1`），不是 body 里的原值：
      // 实测 JVM `upsert` 命中已有行时 `deleted:"1"` 回 `1`。
      const submitted = parsed?.echo.deleted
      if (submitted !== undefined) result.deleted = submitted
      continue
    }
    // 文本 / 整数列：`null` 等于「未加载」，不出键。
    if (values[key] !== undefined && values[key] !== null) result[key] = values[key]
  }
  // 这一段刻意按字母序写（见上面那段实测）—— 看起来像「随手排的」，其实是契约。
  for (const key of [
    'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model',
    'netType', 'productKey', 'state', 'useScenarios',
  ] as const) {
    if (values[key] !== undefined && values[key] !== null) result[key] = values[key]
  }
  const categoryId = values.categoryId
  const protocolId = values.protocolId
  if (categoryId !== undefined && categoryId !== null) result.category = String(categoryId)
  if (protocolId !== undefined && protocolId !== null) result.protocol = String(protocolId)
  // 关联集合的出席与内容取自 {@link AssetBodyValues}（已按文档顺序判过、元素已归一）。
  // 传不进 `parsed` 的调用方（单测直接调 `writeView()`）仍按老路从 body 读。
  const thingModels = parsed === undefined ? associationIdsOfOrEmpty(body.thingModels) : parsed.thingModels
  const protocols = parsed === undefined ? associationIdsOfOrEmpty(body.protocols) : parsed.protocols
  if (thingModels !== undefined) result.thingModels = thingModels
  if (protocols !== undefined) result.protocols = protocols
  if (values.updater !== undefined) result.updaterId = String(values.updater)
  // `creatorId` 与 `creator` 成对：`upsert` 新建分支提交了 creator 时**也**要出这两个键
  // （实测 JVM：`{"name":"un2","creator":{"id":777}}` → `"creator":"777"` +
  // `"creatorId":"777"`；不提交则两个键都不出）。
  void creator
  if (values.creator !== undefined && values.creator !== null) {
    result.creatorId = String(values.creator)
  }
  if (categoryId !== undefined) result.categoryId = categoryId === null ? null : String(categoryId)
  if (protocolId !== undefined) result.protocolId = protocolId === null ? null : String(protocolId)
  if (thingModels !== undefined) result.thingModelIds = thingModels
  if (protocols !== undefined) result.protocolIds = protocols
  return result
}

/**
 * `create` / `upsert`（新建分支）的设备回包 = **`IotDevice` 的 `draft` 视图**。
 *
 * 与 {@link writeView}（产品）同一条规则，三处差别：
 *
 * 1. 键序里 `status` 紧跟 `deleted`（`IotDevice : BaseNode, BaseCreateTime,
 *    BaseUpdateTime, BaseAudit, BaseDeleted, BaseStatus, BaseTenant`）；
 * 2. 关联段有三个：`categories`（与 `categoryIds` 成对）、`area`（`@ManyToOne` 的 id 视图）、
 *    `thingModels` / `protocols`（两个 `@ManyToMany`）；
 * 3. `categoryIds` / `areaId` 两个**扁平 id 视图**排在 `creatorId` 之后，
 *    而不是像产品那样紧贴 `category` / `protocol`。
 *
 * 逐条实测（`PORT=48098`）：
 *
 * ```
 * {"name":"dev-min"}                    → 无 categoryIds / thingModels / areaId
 * {"name":"dev-ce","categoryIds":[]}     → "categories":[],…,"categoryIds":[]
 * {"name":"dev-area","areaId":…}         → "area":"…",…,"areaId":"…"
 * {"name":"dev-full",…,"status":2}       → status 2
 * {"name":"dev-sn","status":null}        → status **1**（缺省值，不是 null）
 * ```
 */
export function deviceWriteView(
  values: Record<string, unknown>,
  id: string,
  creator: boolean,
  body: Readonly<Record<string, unknown>>,
  categories: readonly string[],
  user: string,
  parsed?: AssetBodyValues,
): Record<string, unknown> {
  const result: Record<string, unknown> = { id }
  for (const key of [
    'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'updater', 'creator',
    'deleted', 'status', 'tenantId',
  ] as const) {
    // `status` 的出席规则与别人不同：`create` 恒出（含缺省 1），`upsert`（新建）只在
    // 提交过时出 —— 与 `creator` 同一条逻辑（见 `writeDevice` 里那段注释）。
    if (key === 'status' && !creator && !Object.hasOwn(body, 'status')) continue
    // `deleted` 与产品 `writeView` 同一条（见那里）：`upsert` 已有行时库里不写、
    // 回包显示提交值。
    if (key === 'deleted' && !Object.hasOwn(values, 'deleted') && Object.hasOwn(body, 'deleted')) {
      // 显示**归一后**的值（`"1"` → `1`、`1.9` → `1`），不是 body 里的原值：
      // 实测 JVM `upsert` 命中已有行时 `deleted:"1"` 回 `1`。
      const submitted = parsed?.echo.deleted
      if (submitted !== undefined) result.deleted = submitted
      continue
    }
    if (values[key] !== undefined && values[key] !== null) result[key] = values[key]
  }
  // 中段按**字母序**（与产品同一个来由，见 `writeView` 上面那段实测）：
  // `activeTime < address < … < videoUrl`，而 `config` / `displayConfig` 排在
  // `videoUrl` **之后** —— 它们是 `jsonb`，在 Kotlin 里与别的属性不同组。
  for (const key of [
    'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType',
    'installDate', 'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime',
    'ratedCurrent', 'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl',
  ] as const) {
    if (values[key] !== undefined && values[key] !== null) result[key] = values[key]
  }
  /**
   * 两个 JSONB 列在**回包里**是**对象**，不是入库那段 JSON 文本。
   *
   * 这一条是写侧对拍剩下的一半：库里写对了，回包却把 `values` 里那段文本原样吐出去，
   * 于是同一个 `config` 在 `create` 回包里是 `"{\"modbus\":{}}"`（字符串）、在
   * `get` 里是对象 —— JVM 两处都是对象。实测（`:48098` vs `:48192`，20 个形状）：
   *
   * ```
   * create {config:{}}         JVM 回 {"modbus":null,"s7":null}        TS 回 "{}"            ← 分叉
   * create {config:{aaa:1}}    JVM 回 {"modbus":null,"s7":null}        TS 回 "{\"aaa\":1}"   ← 分叉（未知键也要丢）
   * create {displayConfig:{}}  JVM 回 {twoDimensional:null,…}          TS 回 "{}"            ← 分叉
   * ```
   *
   * 所以这里**复用读侧那两个归一函数**，而不是另写一份：「回包看到的就是下次 `get`
   * 看到的」这条一致性不该靠两处实现各自记得。`undefined`（解析不出对象）时不出键，
   * 与其它可空列同判据。
   */
  for (const key of ['config', 'displayConfig'] as const) {
    if (values[key] === undefined || values[key] === null) continue
    const normalized = key === 'config'
      ? normalizeDeviceConfig(values[key])
      : normalizeDisplayConfig(values[key])
    if (normalized !== undefined) result[key] = normalized
  }
  const areaId = values.areaId
  const submittedCategories = parsed === undefined ? hasCategories(body) : parsed.hasCategories
  if (submittedCategories) result.categories = categories
  if (areaId !== undefined && areaId !== null) result.area = String(areaId)
  const thingModels = parsed === undefined ? associationIdsOfOrEmpty(body.thingModels) : parsed.thingModels
  const protocols = parsed === undefined ? associationIdsOfOrEmpty(body.protocols) : parsed.protocols
  if (thingModels !== undefined) result.thingModels = thingModels
  if (protocols !== undefined) result.protocols = protocols
  result.updaterId = user
  if (values.creator !== undefined && values.creator !== null) {
    result.creatorId = String(values.creator)
  }
  if (submittedCategories) result.categoryIds = categories
  if (areaId !== undefined) result.areaId = areaId === null ? null : String(areaId)
  // 两个集合的扁平 id 视图排在**最后**（与产品同一位置）。原来它们紧跟各自的集合，
  // 实测 `device create` 全字段时 JVM 是 `…, updaterId, creatorId, categoryIds,
  // areaId, thingModelIds, protocolIds` —— 两处位置都错。
  if (thingModels !== undefined) result.thingModelIds = thingModels
  if (protocols !== undefined) result.protocolIds = protocols
  return result
}

/** `body[property]` 的 id 列表；没提交就回 `undefined`（与「提交了空数组」区分）。 */
function associationIdsOfOrEmpty(value: unknown): readonly string[] | undefined {
  if (value === undefined) return undefined
  if (value === null) return []
  return associationIdsOf(value, '')
}
