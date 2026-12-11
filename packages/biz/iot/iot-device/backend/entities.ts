/**
 * 「产品与设备」域的实体声明。
 *
 * 四张主表加两张关联表、`base_node_relation`，列形状取自完整迁移链
 * （基础 `V1000.*__model_jimmer_generated.sql` 加上其后所有 `ALTER`）。
 *
 * 五条与「Kotlin 实体字段」不同、但必须照**两种方言的迁移链**来的事实：
 *
 * 1. **两个分类表没有 `parent_id` 列**。`V20260826_091600__simplify_iot_categories_and_seed_node_types.sql`
 *    把它连同 `create_time` / `deleted` / `status` 一起删了；层级关系从
 *    `V20260826_091590__migrate_category_hierarchy_to_node_relations.sql` 起改由
 *    `base_node_relation(relation='contains')` 承载，`from_node_id` / `to_node_id`
 *    直接就是分类的 `id`（负 id 是迁移补的边）。所以实体里没有 `parentId`，树的读写
 *    全走 `BaseNodeRelation`。
 * 2. **`iot_device.limit_current` 与 `iot_device.product_id` 不进实体**：PG 生产库上
 *    两列都在（`information_schema` 实测），但 SQLite 迁移链里**没有**这两列，
 *    声明了会让 `modelOfDescriptor()` 在 sql.js 上拼出 `no such column`。
 *    读侧的 `productId` 走视图 `iot_device_product_link`（两方言都有）。
 * 3. **`iot_product.remark` 必须声明**：它在 PG 与 SQLite 里都有（`text`），
 *    而 `ProductView` 的响应体里 `remark` 有值才出 —— 少声明一列就是静默丢字段。
 * 4. **`latitude` / `longitude` 是 `numeric`**（PG）。实体里声明成
 *    `double precision`（SQLite 侧就是 REAL、语义一致），读侧对它拿到的字符串
 *    再做 `Number()`：`pg` 对 `numeric` 交回**字符串** `"12.34"`，而 JVM 的
 *    `BigDecimal` 序列化成**数字** `12.34` —— 不转就与 JVM 的类型分叉。
 * 5. **`product_key` / `device_key` 只透传、不派生**：写侧照 body 原样落库
 *    （`create` / `upsert` / `update` 三条都写），读侧原样回。名称派生是**前端**
 *    的体验（表单只读 + `identifierFromName` 预览），后端不参与。
 *
 * 声明成 `varchar` 的文本列（`config` / `display_config`）对应库里的 `JSONB`：与
 * `IotScadaAsset.content` 同一条理由 —— `simple-json` 会在写入前 `JSON.stringify`，
 * 而这里要保证两种方言都收同一份**原文**，编解码留在 service 里显式做。
 * 但**读回时 PG 的 `jsonb` 已经是对象**（驱动直接 parse），所以归一函数两种形状都收
 * （`typeof value === 'string'` 才 `JSON.parse`）。
 *
 * `id` 是 BIGINT 雪花号：读侧一律 `CAST(... AS TEXT)`（sql.js 会把 19 位号舍成
 * 同一个 double）。`tgm-ext` 的投影端口已按描述符里的 `bigint` 自动加这个 cast；
 * 裸 SQL 查询仍要自己写 `CAST(... AS TEXT)`，写侧把十进制字符串直接交给
 * `tgm-ext` 的描述符写入端口。
 */
import { defineEntity } from '@zjarlin/entity-model/backend'

/** `iot_product` —— 产品模型。最终列形状见文件头。 */
export const IotProduct = defineEntity(
  'IotProduct',
  'iot_product',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    deleted: { type: 'integer' },
    name: { type: 'varchar', nullable: true },
    productKey: { type: 'varchar', nullable: true },
    categoryId: { type: 'bigint', nullable: true },
    manufacturer: { type: 'varchar', nullable: true },
    model: { type: 'varchar', nullable: true },
    icon: { type: 'varchar', nullable: true },
    description: { type: 'varchar', nullable: true },
    remark: { type: 'varchar', nullable: true },
    protocolId: { type: 'bigint', nullable: true },
    dataFormat: { type: 'integer', nullable: true },
    netType: { type: 'integer', nullable: true },
    authType: { type: 'integer', nullable: true },
    config: { type: 'varchar', nullable: true },
    state: { type: 'integer', nullable: true },
    useScenarios: { type: 'varchar', nullable: true },
    image: { type: 'varchar', nullable: true },
    tenantId: { type: 'bigint', nullable: true },
    namespace: { type: 'varchar', nullable: true },
    nodeType: { type: 'varchar' },
  },
)

/** `iot_product_category` —— 极简产品分类（5 列，无 parent_id）。 */
export const IotProductCategory = defineEntity(
  'IotProductCategory',
  'iot_product_category',
  [],
  {
    id: { type: 'bigint', primary: true },
    name: { type: 'varchar', nullable: true },
    namespace: { type: 'varchar' },
    nodeType: { type: 'varchar' },
    sort: { type: 'integer', nullable: true },
  },
)

/** `iot_device` —— 设备。前端表单实际写入的标量列见 `service/asset-write.ts`。 */
export const IotDevice = defineEntity(
  'IotDevice',
  'iot_device',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    name: { type: 'varchar', nullable: true },
    deleted: { type: 'integer' },
    tenantId: { type: 'bigint', nullable: true },
    onlineTime: { type: 'varchar', nullable: true },
    offlineTime: { type: 'varchar', nullable: true },
    activeTime: { type: 'varchar', nullable: true },
    keepaliveTime: { type: 'integer', nullable: true },
    latitude: { type: 'double precision', nullable: true },
    longitude: { type: 'double precision', nullable: true },
    deviceKey: { type: 'varchar', nullable: true },
    serialNumber: { type: 'varchar', nullable: true },
    industryType: { type: 'varchar', nullable: true },
    areaId: { type: 'bigint', nullable: true },
    address: { type: 'varchar', nullable: true },
    // PG 侧是 `jsonb`：不 cast 的话驱动先 `JSON.parse`，19 位整数在那一刻就舍了
    // （`2121000000000000009` → `…000`）。`readAs: 'text'` 让投影变成
    // `cast(列 as text)`，读侧拿原文再走 `parseJsonPreservingNumbers()`。
    config: { type: 'varchar', nullable: true, readAs: 'text' },
    displayConfig: { type: 'varchar', nullable: true, readAs: 'text' },
    videoUrl: { type: 'varchar', nullable: true },
    image: { type: 'varchar', nullable: true },
    status: { type: 'integer' },
    ratedCurrent: { type: 'double precision', nullable: true },
    deviceStatus: { type: 'varchar', nullable: true },
    rulePlanId: { type: 'bigint', nullable: true },
    installDate: { type: 'varchar', nullable: true },
    topologyLimitCurrent: { type: 'double precision', nullable: true },
    namespace: { type: 'varchar', nullable: true },
    nodeType: { type: 'varchar' },
  },
)

/** `iot_device_category` —— 极简设备分类（4 列，无 parent_id / sort）。 */
export const IotDeviceCategory = defineEntity(
  'IotDeviceCategory',
  'iot_device_category',
  [],
  {
    id: { type: 'bigint', primary: true },
    name: { type: 'varchar', nullable: true },
    namespace: { type: 'varchar' },
    nodeType: { type: 'varchar' },
  },
)

/**
 * `iot_protocol` —— 接入协议。
 *
 * 只是**读**：产品/设备的 `allProtocols` / `protocol` / `protocols` 都投影成
 * **协议整对象**（13 键：`id, createTime, updateTime, name?, protocolKey?,
 * protocolType, builtin, protocolCategory?, boundedContext?, communicationModel?,
 * pointTerm?, addressTerm?, description?`，后七个「有值才出」）。上一版注释写的
 * 「7 键精简视图」是错的 —— 182 实测 `protocol` 把 `protocolCategory` / `pointTerm`
 * 等都带着。协议本身的维护在协议管理域，不在本包。
 *
 * 两个 NOT NULL 列照库声明：`protocol_type`（`integer`）与 `builtin`（`boolean`）。
 * `config` 是 `text`（PG 侧同为 `text`），本包不解析它。
 */
export const IotProtocol = defineEntity(
  'IotProtocol',
  'iot_protocol',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    deleted: { type: 'integer' },
    name: { type: 'varchar', nullable: true },
    protocolKey: { type: 'varchar', nullable: true },
    protocolType: { type: 'integer' },
    config: { type: 'varchar', nullable: true },
    builtin: { type: 'boolean' },
    protocolCategory: { type: 'varchar', nullable: true },
    boundedContext: { type: 'varchar', nullable: true },
    communicationModel: { type: 'varchar', nullable: true },
    pointTerm: { type: 'varchar', nullable: true },
    addressTerm: { type: 'varchar', nullable: true },
    description: { type: 'varchar', nullable: true },
  },
)

/**
 * `iot_thing_model` —— 物模型（属性/事件/服务定义）。
 *
 * 也只读：产品/设备的 `thingModels` / `allThingModels` 把它投影成物模型视图。
 *
 * 四个 `*_spec` 列在 PG 上是 `jsonb`、SQLite 上是 `TEXT`，这里一律声明成
 * `varchar` 让两种方言都交出**原文**（同 `IotDevice.config` 的理由：`simple-json`
 * 会在写出前 `JSON.stringify`，而这里要的正是「原样交给 service 归一」）。
 *
 * `description` 在早期迁移里是 `NOT NULL`，生产库实测已经放开（`\d iot_thing_model`
 * 的 Nullable 列为空）—— 以库为准声明可空，声明成非空会在写入真实 NULL 时炸。
 */
export const IotThingModel = defineEntity(
  'IotThingModel',
  'iot_thing_model',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    deleted: { type: 'integer' },
    accessMode: { type: 'varchar', nullable: true },
    dataType: { type: 'varchar', nullable: true },
    description: { type: 'varchar', nullable: true },
    identifier: { type: 'varchar' },
    name: { type: 'varchar', nullable: true },
    type: { type: 'varchar' },
    unit: { type: 'varchar', nullable: true },
    // 四个同为 PG `jsonb`：理由与 `IotDevice.config` 相同（`serviceSpec.value`
    // 走的是 JVM 的 `Object` 通道，19 位整数要逐字还原）。
    protocolSpec: { type: 'varchar', nullable: true, readAs: 'text' },
    eventSpec: { type: 'varchar', nullable: true, readAs: 'text' },
    serviceSpec: { type: 'varchar', nullable: true, readAs: 'text' },
    propertySpec: { type: 'varchar', nullable: true, readAs: 'text' },
  },
)

/**
 * `base_node_relation` —— 分类层级与设备-产品绑定的公共关系表。
 *
 * 分类树只认 `relation = 'contains'` 且 `graph_id IS NULL` 的边，
 * `from_node_id` 是父分类 id、`to_node_id` 是子分类 id。设备-产品绑定是
 * `relation = 'PRODUCT'` 的边（经视图 `iot_device_product_link` 投影）。
 *
 * `id` 是雪花号（迁移里建了 sequence 默认），写侧用 `legacyIdGenerator` 补号。
 */
export const BaseNodeRelation = defineEntity(
  'BaseNodeRelation',
  'base_node_relation',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    graphId: { type: 'bigint', nullable: true },
    graphVersion: { type: 'integer' },
    fromNodeId: { type: 'bigint' },
    toNodeId: { type: 'bigint' },
    relation: { type: 'varchar', nullable: true },
    slot: { type: 'varchar' },
    // 装配工作台按 `sort` 排组件/连接/点位边（Kotlin `ORDER BY o.sort`）；
    // DDL 里这列随雪花号统一迁移补上，之前 TS 侧没人读所以没声明。
    sort: { type: 'integer', default: 0 },
  },
)

/**
 * `device_category_mapping` —— 设备与设备分类的多对多中间表。
 *
 * 设备表单提交 `categoryIds` 数组，回显 `categories` 对象列表；两端都读写这张表。
 * `iot_device_category_do_id` 是列名里的历史后缀，不能按驼峰推导，显式写 `name`。
 */
export const DeviceCategoryMapping = defineEntity(
  'DeviceCategoryMapping',
  'device_category_mapping',
  [],
  {
    deviceId: { type: 'bigint', primary: true },
    categoryId: { type: 'bigint', primary: true, name: 'iot_device_category_do_id' },
  },
)

/** 本包声明的全部实体，供宿主 `setEntities()` 整体注册。 */
export const IOT_DEVICE_ENTITIES = [
  IotProduct,
  IotProductCategory,
  IotDevice,
  IotDeviceCategory,
  IotProtocol,
  IotThingModel,
  BaseNodeRelation,
  DeviceCategoryMapping,
] as const
