/**
 * 「产品与设备」域的实体声明。
 *
 * 四张主表加上分类树依赖的 `base_node_relation`。列形状取自
 * Kotlin 侧 `iot-contracts` 的完整迁移链（基础 `V1000.*__model_jimmer_generated.sql`
 * 加上其后所有 `ALTER`），两种方言的迁移 bundle 里都已建表。
 *
 * 两处与「Kotlin 实体字段」不同、但必须照库来的事实：
 *
 * 1. **两个分类表没有 `parent_id` 列**。`V20260826_091600__simplify_iot_categories_and_seed_node_types.sql`
 *    把它连同 `create_time` / `deleted` / `status` 一起删了；层级关系从
 *    `V20260826_091590__migrate_category_hierarchy_to_node_relations.sql` 起改由
 *    `base_node_relation(relation='contains')` 承载，`from_node_id` / `to_node_id`
 *    直接就是分类的 `id`（负 id 是迁移补的边）。所以实体里没有 `parentId`，树的读写
 *    全走 `BaseNodeRelation`。
 * 2. **`iot_device.product_id` 是遗留列**：实体侧 `IotDevice.product` 走视图
 *    `iot_device_product_link`（底层是 `base_node_relation` 的 `PRODUCT` 边），但表里
 *    那列仍在。本包读侧两种都认（先视图、退化到列），写侧保持原样不动列。
 *
 * 声明成 `varchar` 的文本列（`config` / `display_config`）对应库里的 `JSONB`：与
 * `IotScadaAsset.content` 同一条理由 —— `simple-json` 会在写入前 `JSON.stringify`，
 * 而这里要保证两种方言都收同一份**原文**，编解码留在 service 里显式做。
 *
 * `id` 是 BIGINT 雪花号：模型端口按描述符自动 `cast(... as text)`，裸 SQL 查询
 * 自己写 `CAST(... AS TEXT)`（sql.js 会把 19 位号舍成
 * 同一个 double），写侧把十进制字符串直接交给 `grm-db` 的描述符写入端口。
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
    limitCurrent: { type: 'double precision', nullable: true },
    latitude: { type: 'double precision', nullable: true },
    longitude: { type: 'double precision', nullable: true },
    deviceKey: { type: 'varchar', nullable: true },
    serialNumber: { type: 'varchar', nullable: true },
    industryType: { type: 'varchar', nullable: true },
    productId: { type: 'bigint', nullable: true },
    areaId: { type: 'bigint', nullable: true },
    address: { type: 'varchar', nullable: true },
    config: { type: 'varchar', nullable: true },
    displayConfig: { type: 'varchar', nullable: true },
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
  BaseNodeRelation,
  DeviceCategoryMapping,
] as const
