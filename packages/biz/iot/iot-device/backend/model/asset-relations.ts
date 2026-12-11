/**
 * 「产品与设备」用到、但**不适合**作为实体声明的七张表/视图。
 *
 * ## 为什么不是 `entities.ts` 里的 `defineEntity`
 *
 * 实体（`IOT_DEVICE_ENTITIES`）有两条硬约束，这七张表都过不去：
 *
 * 1. **要能建出 ts-grm 模型**。`grm-registration.test.ts` 钉住「本仓 129 张表里
 *    恰好 7 张建不出模型」（5 张复合主键 + `DeviceCategoryMapping` + 另一张），
 *    多一张就会红 —— 而 `device_category_mapping` / 四张关联表全是双列复合主键，
 *    本来也建不出来（`modelOfDescriptor()` 显式拒绝，见 tgm-ext 的 `model.ts` 文件头）。
 * 2. **实体贡献会进宿主的 `entities.generated.ts`**。这七张表里 `system_area` 属于
 *    系统域（它自己的包已经声明过），`iot_node` 是迁移期产物、业务代码一个字都不该写；
 *    把它们塞进 IoT 包的贡献里等于让两个包声明同一张表。
 *
 * 所以这里只**登记描述符**（`registerDescriptors()`）：读走 `db.selects()` /
 * `db.queries()`，写走 `db.inserts()` / `db.deletes()`，四条端口都只认描述符。
 * 描述符覆盖全部表（含建不出模型的），这正是它们存在的理由。
 *
 * ## 模块求值期登记，不是 `apply()` 里
 *
 * `registerDescriptors()` 是**同步、无容器**的（一个模块级 `Map`）。放在模块顶层
 * 意味着「import 到这个文件」= 「描述符已在」，而 service 的构造期（DI 解析）一定
 * 在某个 import 之后 —— 于是不存在「调用顺序不对就查不到描述符」的窗口。
 * 放进 `apply()`/`@Single` 的构造器会把这件事变成一次由装载顺序决定的赌博。
 *
 * ## 列类型只允许描述符里的那七种
 *
 * `DescriptorColumnType` 是封闭联合（`bigint | varchar | integer | boolean |
 * simple-json | double precision | numeric`）。`system_area.parent_id` 是
 * `bigint`、`type` 是 `integer`（PG 实测 `int4`），逐列照库声明。
 *
 * ## 两个方言的差异在这里是**零**
 *
 * 七张表在 SQLite 与 PG 上的列名与语义完全一致（SQLite 侧没有 `area` 的
 * `parent_id` 之外的花样）。唯一要注意的是 `iot_node.id` 在两个方言都是
 * 雪花号（19 位）→ 一律 `bigint`，读回被投影成 `cast(… as text)`。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

/**
 * `iot_product_protocol` —— 产品 ↔ 附加协议（Jimmer `@ManyToMany`）。
 *
 * 存的是 `protocol_id` 而不是 `iot_protocol_do_id`（与设备分类映射表不同）：
 * 列名照库，别按驼峰推导。
 */
export const IotProductProtocolLink: ModelDescriptor = {
  name: 'IotProductProtocolLink',
  tableName: 'iot_product_protocol',
  columns: {
    productId: { type: 'bigint', name: 'product_id', primary: true },
    protocolId: { type: 'bigint', name: 'protocol_id', primary: true },
  },
}

/** `iot_product_thing_model` —— 产品 ↔ 物模型。 */
export const IotProductThingModelLink: ModelDescriptor = {
  name: 'IotProductThingModelLink',
  tableName: 'iot_product_thing_model',
  columns: {
    productId: { type: 'bigint', name: 'product_id', primary: true },
    thingModelId: { type: 'bigint', name: 'thing_model_id', primary: true },
  },
}

/** `iot_device_protocol` —— 设备 ↔ 自有协议。 */
export const IotDeviceProtocolLink: ModelDescriptor = {
  name: 'IotDeviceProtocolLink',
  tableName: 'iot_device_protocol',
  columns: {
    deviceId: { type: 'bigint', name: 'device_id', primary: true },
    protocolId: { type: 'bigint', name: 'protocol_id', primary: true },
  },
}

/** `iot_device_thing_model` —— 设备 ↔ 自有物模型。 */
export const IotDeviceThingModelLink: ModelDescriptor = {
  name: 'IotDeviceThingModelLink',
  tableName: 'iot_device_thing_model',
  columns: {
    deviceId: { type: 'bigint', name: 'device_id', primary: true },
    thingModelId: { type: 'bigint', name: 'thing_model_id', primary: true },
  },
}

/**
 * `iot_device_product_link` —— **视图**，设备的「所属产品」这一条边。
 *
 * 为什么必须走它：`iot_device.product_id` 这一列在 PG 生产库上存在但**全是 NULL**
 * （实测），真正的归属边是 `base_node_relation(relation='PRODUCT')`；两方言的迁移链
 * 都建了这个视图把边投影成 `(device_id, product_id)`。实体里也没有 `productId`
 * （SQLite 迁移链没有那一列，声明了会让 sql.js 拼出 `no such column`）。
 *
 * 视图没有主键：`primary` 一个都不标 —— 这张表只读，`deletes()` / `inserts()`
 * 不会被调用（写边要改的是 `base_node_relation`）。
 */
export const IotDeviceProductLinkView: ModelDescriptor = {
  name: 'IotDeviceProductLinkView',
  tableName: 'iot_device_product_link',
  columns: {
    deviceId: { type: 'bigint', name: 'device_id' },
    productId: { type: 'bigint', name: 'product_id' },
  },
}

/**
 * `system_area` —— 设备的「所属地区」（Jimmer `@ManyToOne`，`ForeignKeyType.FAKE`）。
 *
 * **不是**本包的实体：地区维护在系统域，这里只读它的 5 个响应键
 * （`id / createTime / updateTime / name / type`）。`parent_id` 声明了但响应里不投影
 * —— 实测设备的 `area` 对象恰好 5 键，多一个就是契约变化。
 *
 * `id` 在库里是 `integer`（实测 `int4`，不是雪花号）：读回来是 `number`，
 * 响应里要 `String(...)`（JVM 的 `Long` 序列化成 `"1"`）。
 */
export const IotAreaView: ModelDescriptor = {
  name: 'IotAreaView',
  tableName: 'system_area',
  columns: {
    id: { type: 'integer', name: 'id', primary: true },
    createTime: { type: 'varchar', name: 'create_time', nullable: true },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
    updater: { type: 'bigint', name: 'updater', nullable: true },
    creator: { type: 'bigint', name: 'creator', nullable: true },
    name: { type: 'varchar', name: 'name', nullable: true },
    type: { type: 'integer', name: 'type', nullable: true },
    parentId: { type: 'bigint', name: 'parent_id', nullable: true },
  },
}

/**
 * `iot_node` —— 图的**节点登记表**（`source_type` + `source_id` 指向业务行）。
 *
 * 业务代码一个字都不写它：`iot_product` / `iot_device` 各有一个 AFTER INSERT OR UPDATE
 * 触发器（`iot_register_asset_node('PRODUCT'/'DEVICE')`）自动维护，且
 * `UNIQUE(source_type, source_id)` 让手工插必然撞。这里登记描述符只有一个用途：
 * 树移动时要知道「某个 id 在图里是哪一类节点」，以及测试里能数出触发器写了什么。
 */
export const IotNodeRef: ModelDescriptor = {
  name: 'IotNodeRef',
  tableName: 'iot_node',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    kind: { type: 'varchar', name: 'kind', nullable: true },
    sourceType: { type: 'varchar', name: 'source_type', nullable: true },
    sourceId: { type: 'bigint', name: 'source_id', nullable: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    archived: { type: 'boolean', name: 'archived', nullable: true },
  },
}

/** 本文件登记的全部描述符，模块求值期一次性进 `BUILT_DESCRIPTORS`。 */
export const ASSET_RELATION_DESCRIPTORS: readonly ModelDescriptor[] = [
  IotProductProtocolLink,
  IotProductThingModelLink,
  IotDeviceProtocolLink,
  IotDeviceThingModelLink,
  IotDeviceProductLinkView,
  IotAreaView,
  IotNodeRef,
]

registerDescriptors(ASSET_RELATION_DESCRIPTORS)
