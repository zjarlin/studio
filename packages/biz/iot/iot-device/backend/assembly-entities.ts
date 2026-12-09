/**
 * 组件库（`/iot/component`）读写的表声明。
 *
 * 只声明这一域新增/独占的四张表：`iot_component_catalog`、`iot_model_document`、
 * `iot_node`、`iot_component_instance`。`base_node_relation` 已在 `iot-device-ui`
 * 的后端半边以同名实体 `BaseNodeRelation` 注册，本域通过同一个实体名读写
 * MODEL 边，绝不能在这里再声明一份（ts-grm 会以同名模型冲突报错）。
 *
 * 列形状来自 Kotlin 侧 `iot-contracts` 的 `db/migration/` 最终态：
 * 雪花号统一后 `iot_node.id` / `iot_model_document.id` 都是 BIGINT（不再是 UUID），
 * `iot_node.tenant_id` 可空（NULL = 共享），`iot_component_catalog` 自身没有租户列。
 */
import { defineEntity } from '@zjarlin/entity-model/backend'

/**
 * `iot_node` —— 所有聚合节点的公共表，承载租户归属与归档标记。
 *
 * 组件定义与物模型版本都以一行的身份挂在这里（kind 分别是
 * `COMPONENT_DEFINITION` / `MODEL`）；组件表、模型表自己不带 tenant_id。
 */
export const IotNode = defineEntity(
  'IotNode',
  'iot_node',
  [],
  {
    id: { type: 'bigint', primary: true },
    kind: { type: 'varchar' },
    sourceType: { type: 'varchar', nullable: true },
    sourceId: { type: 'bigint', nullable: true },
    tenantId: { type: 'bigint', nullable: true },
    archived: { type: 'boolean', default: false },
    createTime: { type: 'varchar', name: 'created_at' },
  },
)

/**
 * `iot_component_catalog` —— 组件定义：协议 + 物模型的复用单元。
 *
 * `protocolConfiguration` 是 JSON 文本（`AssemblyProtocolConfiguration`），
 * 由服务端原样写出、读出；`componentKey` 从协议码 + 模型键派生。
 */
export const IotComponentCatalog = defineEntity(
  'IotComponentCatalog',
  'iot_component_catalog',
  [],
  {
    id: { type: 'bigint', primary: true },
    componentKey: { type: 'varchar', name: 'component_key' },
    title: { type: 'varchar' },
    protocolConfiguration: { type: 'varchar', name: 'protocol_configuration' },
    createdAt: { type: 'varchar', name: 'created_at' },
    updatedAt: { type: 'varchar', name: 'updated_at' },
  },
)

/**
 * `iot_model_document` —— 已发布的物模型版本。
 *
 * `document` 在 PG 是 JSONB、SQLite 是 TEXT；实体按 varchar 声明、读取时显式
 * `CAST(... AS TEXT)`，两种方言都拿到 JSON 字符串。发布后不可变（DB 触发器），
 * 本域只 INSERT，不 UPDATE/DELETE 文档本身。
 */
export const IotModelDocument = defineEntity(
  'IotModelDocument',
  'iot_model_document',
  [],
  {
    id: { type: 'bigint', primary: true },
    modelKey: { type: 'varchar', name: 'model_key' },
    version: { type: 'integer' },
    title: { type: 'varchar' },
    document: { type: 'varchar' },
    digest: { type: 'varchar' },
    createdAt: { type: 'varchar', name: 'created_at' },
  },
)

/**
 * `iot_component_instance` —— 组件实例（产品清单/设备装配对组件的引用）。
 *
 * 删除组件前要查 `catalog_id = ? AND archived = false` 的引用数，有引用则拒绝删除。
 */
export const IotComponentInstance = defineEntity(
  'IotComponentInstance',
  'iot_component_instance',
  [],
  {
    id: { type: 'bigint', primary: true },
    componentKey: { type: 'varchar', name: 'component_key' },
    instanceKey: { type: 'varchar', name: 'instance_key' },
    title: { type: 'varchar' },
    catalogId: { type: 'bigint', name: 'catalog_id', nullable: true },
    archived: { type: 'boolean', default: false },
    protocolConfiguration: { type: 'varchar', name: 'protocol_configuration', nullable: true },
  },
)

/**
 * `iot_assembly_state` —— 装配的当前状态（每个 owner 一条）。
 *
 * 主键是 `owner_id`（指向 `iot_node`，不是独立 id）。`protocol_configuration`
 * 与 `connection_id` 是 V20261107 之后补的列；读侧会连同存量模板地址一起返回供迁移审计，
 * 写侧只落协议种类（`properties` 恒为空数组）。
 * `private_model` 是 V20261227 补的私有能力片段（键不带前缀，与本体模型同一命名空间）。
 */
export const IotAssemblyState = defineEntity(
  'IotAssemblyState',
  'iot_assembly_state',
  [],
  {
    ownerId: { type: 'bigint', primary: true, name: 'owner_id' },
    revision: { type: 'bigint' },
    enabled: { type: 'boolean', default: false },
    protocolConfiguration: { type: 'varchar', name: 'protocol_configuration', nullable: true },
    connectionId: { type: 'bigint', name: 'connection_id', nullable: true },
    // 私有能力（`V20261227` 加的列）：产品/设备自定义、不进模型库的 WoT 片段。
    // 与 `protocol_configuration` 同一处置 —— 两种方言上都是 TEXT，读到的是 JSON 原文。
    privateModel: { type: 'varchar', name: 'private_model', nullable: true },
  },
)

/** `iot_connection` —— 现场连接（协议、地址、超时/轮询间隔）。 */
export const IotConnection = defineEntity(
  'IotConnection',
  'iot_connection',
  [],
  {
    id: { type: 'bigint', primary: true },
    name: { type: 'varchar' },
    driverId: { type: 'varchar', name: 'driver_id' },
    protocolCode: { type: 'varchar', name: 'protocol_code' },
    connectionString: { type: 'varchar', name: 'connection_string' },
    timeoutMillis: { type: 'bigint', name: 'timeout_millis' },
    intervalMillis: { type: 'bigint', name: 'interval_millis' },
    enabled: { type: 'boolean', default: false },
  },
)

/** `iot_interaction_instance` —— 交互实例（属性/动作/事件），通过边挂到本体或组件实例。 */
export const IotInteractionInstance = defineEntity(
  'IotInteractionInstance',
  'iot_interaction_instance',
  [],
  {
    id: { type: 'bigint', primary: true },
    identifier: { type: 'varchar' },
    kind: { type: 'varchar' },
  },
)

/** `iot_interaction_binding` —— 交互实例的点位绑定（地址、缩放、自定义点类型 JSON）。 */
export const IotInteractionBinding = defineEntity(
  'IotInteractionBinding',
  'iot_interaction_binding',
  [],
  {
    id: { type: 'bigint', primary: true },
    readAddress: { type: 'varchar', name: 'read_address', nullable: true },
    writeAddress: { type: 'varchar', name: 'write_address', nullable: true },
    scale: { type: 'double precision' },
    offsetValue: { type: 'double precision', name: 'offset_value' },
    quadratic: { type: 'double precision' },
    configuration: { type: 'varchar' },
  },
)

/**
 * `iot_aggregate_latest` —— 每个点位的最新一条观测。
 *
 * `value` / `raw_value` 在 PG 是 JSONB、SQLite 是 TEXT，统一按 varchar 声明，
 * 读侧显式 `CAST(... AS TEXT)` 后自己 parse。时间列同理交给读侧归一成 ISO。
 */
export const IotAggregateLatest = defineEntity(
  'IotAggregateLatest',
  'iot_aggregate_latest',
  [],
  {
    propertyId: { type: 'bigint', primary: true, name: 'property_id' },
    deviceNodeId: { type: 'bigint', name: 'device_node_id' },
    // 四个时间 / JSON 列都 `readAs: 'text'`，三个理由都在映射到 JVM 的那一层：
    // 时间列是 `timestamptz`，`pg` 解析成 `Date` 只有毫秒精度，而 Kotlin 的
    // `Instant` 给 6 位（`…:00.123456Z`）；JSON 列必须拿到 `jsonb::text` 原文，
    // `JSON.parse` 会把 19 位整数舍成附近的另一个数（`9223372036854775807` →
    // `…776000`），这不是格式差异，是**值错**。
    sampledAt: { type: 'varchar', name: 'sampled_at', readAs: 'text' },
    identifier: { type: 'varchar' },
    value: { type: 'varchar', nullable: true, readAs: 'text' },
    rawValue: { type: 'varchar', name: 'raw_value', nullable: true, readAs: 'text' },
    quality: { type: 'varchar' },
    sourceTime: { type: 'varchar', name: 'source_time', nullable: true, readAs: 'text' },
    error: { type: 'varchar', nullable: true },
  },
)

/**
 * `iot_aggregate_telemetry` —— 历史时序表（PG 按 sampled_at 分区）。
 *
 * 主键是 `(sampled_at, id)`，PG 的 id 是 UUID、SQLite 是 INTEGER；这里只声明
 * 一个 id 主键供按描述符的只读端口使用，不写这张表。
 */
export const IotAggregateTelemetry = defineEntity(
  'IotAggregateTelemetry',
  'iot_aggregate_telemetry',
  [],
  {
    id: { type: 'varchar', primary: true },
    sampledAt: { type: 'varchar', name: 'sampled_at', readAs: 'text' },
    propertyId: { type: 'bigint', name: 'property_id' },
    deviceNodeId: { type: 'bigint', name: 'device_node_id' },
    configurationRevision: { type: 'varchar', name: 'configuration_revision' },
    identifier: { type: 'varchar' },
    value: { type: 'varchar', nullable: true, readAs: 'text' },
    rawValue: { type: 'varchar', name: 'raw_value', nullable: true, readAs: 'text' },
    quality: { type: 'varchar' },
    sourceTime: { type: 'varchar', name: 'source_time', nullable: true, readAs: 'text' },
    error: { type: 'varchar', nullable: true },
  },
)

/** `iot_connection_collection_state` —— 每条现场连接的采集循环状态。 */
export const IotConnectionCollectionState = defineEntity(
  'IotConnectionCollectionState',
  'iot_connection_collection_state',
  [],
  {
    deviceNodeId: { type: 'bigint', primary: true, name: 'device_node_id' },
    connectionId: { type: 'bigint', name: 'connection_id' },
    configurationRevision: { type: 'varchar', name: 'configuration_revision' },
    // 三个时间列同样按文本读：`status` 把它们原样交给前端（`Instant?`），
    // 而 `nextPollAt` 还要与 `Date.now()` 比 —— 读侧自己解析文本，精度不丢。
    lastAttemptAt: { type: 'varchar', name: 'last_attempt_at', nullable: true, readAs: 'text' },
    lastSuccessAt: { type: 'varchar', name: 'last_success_at', nullable: true, readAs: 'text' },
    nextPollAt: { type: 'varchar', name: 'next_poll_at', readAs: 'text' },
    failures: { type: 'integer' },
    state: { type: 'varchar' },
    error: { type: 'varchar', nullable: true },
  },
)

/** `iot_observed_event` —— 采集到的事件流，尚未完成规则派发的行由持久标记发现。 */
export const IotObservedEvent = defineEntity(
  'IotObservedEvent',
  'iot_observed_event',
  [],
  {
    id: { type: 'bigint', primary: true },
    deviceNodeId: { type: 'bigint', name: 'device_node_id' },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    configurationRevision: { type: 'varchar', name: 'configuration_revision' },
    interactionKey: { type: 'varchar', name: 'interaction_key' },
    source: { type: 'varchar' },
    // MQTT 实际命中的主题；OPC UA 与旧数据保持 NULL。
    sourceChannel: { type: 'varchar', name: 'source_channel', nullable: true },
    sourceTime: { type: 'varchar', name: 'source_time', nullable: true, readAs: 'text' },
    receivedAt: { type: 'varchar', name: 'received_at', readAs: 'text' },
    data: { type: 'varchar', nullable: true, readAs: 'text' },
    // 一次逻辑事件在采集 worker 内生成，数据库重试复用；历史行回填 legacy:<id>。
    deliveryKey: { type: 'varchar', name: 'delivery_key', nullable: true },
    // 相关规则版本全部成功后才写入；NULL 是待补扫状态，不用 identity 编号推断提交顺序。
    ruleDispatchedAt: { type: 'varchar', name: 'rule_dispatched_at', nullable: true, readAs: 'text' },
  },
)

/** `iot_operation` —— 写点位/调用动作的幂等记录（`request_key` 去重）。 */
export const IotOperation = defineEntity(
  'IotOperation',
  'iot_operation',
  [],
  {
    id: { type: 'bigint', primary: true },
    deviceNodeId: { type: 'bigint', name: 'device_node_id' },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    requestKey: { type: 'varchar', name: 'request_key' },
    requestDigest: { type: 'varchar', name: 'request_digest' },
    configurationRevision: { type: 'varchar', name: 'configuration_revision' },
    kind: { type: 'varchar' },
    interactionKey: { type: 'varchar', name: 'interaction_key' },
    state: { type: 'varchar' },
    input: { type: 'varchar', nullable: true, readAs: 'text' },
    result: { type: 'varchar', nullable: true, readAs: 'text' },
    // 领取时写入的执行令牌；终态回写按它做条件，避免迟到的结果覆盖换届收口。
    executionToken: { type: 'varchar', name: 'execution_token', nullable: true },
    createdAt: { type: 'varchar', name: 'created_at', readAs: 'text' },
    completedAt: { type: 'varchar', name: 'completed_at', nullable: true, readAs: 'text' },
  },
)

/**
 * `iot_driver_binding` / `iot_thing_binding` —— 协议接入的两类绑定。
 *
 * 前端 ingestion 面板的 `/iot/driver-binding/page`、`/iot/thing-binding/page`
 * 读这两张表；`configuration` 是 JSONB/TEXT，按 varchar 声明后由读侧 parse。
 */
export const IotDriverBinding = defineEntity(
  'IotDriverBinding',
  'iot_driver_binding',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar', name: 'create_time' },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', default: 0 },
    status: { type: 'integer', default: 1 },
    ownerNodeId: { type: 'bigint', name: 'owner_node_id' },
    capabilityKey: { type: 'varchar', name: 'capability_key', nullable: true },
    capabilityVersion: { type: 'varchar', name: 'capability_version', nullable: true },
    configuration: { type: 'varchar' },
  },
)

export const IotThingBinding = defineEntity(
  'IotThingBinding',
  'iot_thing_binding',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar', name: 'create_time' },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', default: 0 },
    status: { type: 'integer', default: 1 },
    ownerNodeId: { type: 'bigint', name: 'owner_node_id' },
    thingModelId: { type: 'bigint', name: 'thing_model_id' },
    connectionBindingId: { type: 'bigint', name: 'connection_binding_id', nullable: true },
    capabilityKey: { type: 'varchar', name: 'capability_key', nullable: true },
    capabilityVersion: { type: 'varchar', name: 'capability_version', nullable: true },
    configuration: { type: 'varchar' },
  },
)

/** 本包声明的全部实体，供宿主 `setEntities()` 整体注册。 */
export const IOT_ASSEMBLY_ENTITIES = [
  IotNode,
  IotComponentCatalog,
  IotModelDocument,
  IotComponentInstance,
  IotAssemblyState,
  IotConnection,
  IotInteractionInstance,
  IotInteractionBinding,
  IotAggregateLatest,
  IotAggregateTelemetry,
  IotConnectionCollectionState,
  IotObservedEvent,
  IotOperation,
  IotDriverBinding,
  IotThingBinding,
] as const
