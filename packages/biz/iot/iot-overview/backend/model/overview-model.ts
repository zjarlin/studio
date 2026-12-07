/**
 * IoT 概览统计需要的**私有描述符**与响应形状。
 *
 * 这里不依赖 `iot-device` 的实体：`biz` 包之间不许互相依赖（studio/AGENTS.md），
 * 而概览页要读的表横跨资产与采集运行时。做法与 `device-status-model.ts` 一致 ——
 * 按描述符读（`db.pages()`），模型名一律加 `Overview` 前缀，避免盖掉别的包登记的同名描述符。
 *
 * 只读，不写：本文件只声明列，不声称拥有这些表。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/grm-db/backend'

/** 产品：`category_id` 是主表列；`deleted=1` 是逻辑删。 */
export const OverviewProduct: ModelDescriptor = {
  name: 'OverviewProduct',
  tableName: 'iot_product',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    categoryId: { type: 'bigint', name: 'category_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: false },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    createTime: { type: 'varchar', name: 'create_time', nullable: true },
  },
}

/**
 * 产品分类：极简表，实测只有 `id / name / namespace / node_type / sort`。
 *
 * **没有 `deleted` / `tenant_id`** —— 迁移文件里的 `ALTER TABLE … ADD COLUMN IF NOT EXISTS`
 * 只覆盖真正建表的那条历史，运行库里这两列从未出现（`information_schema.columns` 实测）。
 * 描述符多写一列，`db.pages()` 就会在 WHERE 里引用不存在的列，端点直接 500。
 * 分类是全局台账，租户隔离由产品/设备的 `tenant_id` 负责，这里只按 id / name 读。
 */
export const OverviewProductCategory: ModelDescriptor = {
  name: 'OverviewProductCategory',
  tableName: 'iot_product_category',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    name: { type: 'varchar', name: 'name', nullable: true },
  },
}

/** 设备：状态分布现在看运行时，不再读 `device_status`。 */
export const OverviewDevice: ModelDescriptor = {
  name: 'OverviewDevice',
  tableName: 'iot_device',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    deleted: { type: 'integer', name: 'deleted', nullable: false },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    createTime: { type: 'varchar', name: 'create_time', nullable: true },
  },
}

/**
 * 设备分类：与产品分类同为极简表，实测只有 `id / name / namespace / node_type`，
 * 没有 `deleted` / `tenant_id`（同上的实测结论）。只读 id / name。
 */
export const OverviewDeviceCategory: ModelDescriptor = {
  name: 'OverviewDeviceCategory',
  tableName: 'iot_device_category',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    name: { type: 'varchar', name: 'name', nullable: true },
  },
}

/**
 * 设备—分类多对多中间表：列名里的 `_do_id` 后缀是历史遗留，不能按驼峰推导。
 * 复合主键表没有 ts-grm 模型，正好走按描述符的分页读。
 */
export const OverviewDeviceCategoryMapping: ModelDescriptor = {
  name: 'OverviewDeviceCategoryMapping',
  tableName: 'device_category_mapping',
  columns: {
    deviceId: { type: 'bigint', name: 'device_id', primary: true },
    categoryId: { type: 'bigint', name: 'iot_device_category_do_id', primary: true },
  },
}

/** 图节点：设备 id 要先换成 nodeId 才能读到采集运行时。 */
export const OverviewNode: ModelDescriptor = {
  name: 'OverviewNode',
  tableName: 'iot_node',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    sourceType: { type: 'varchar', name: 'source_type', nullable: true },
    sourceId: { type: 'bigint', name: 'source_id', nullable: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    archived: { type: 'boolean', name: 'archived', nullable: false },
  },
}

/** 装配状态：`enabled=false` 或等于无装配，都算「未启用采集」。 */
export const OverviewAssemblyState: ModelDescriptor = {
  name: 'OverviewAssemblyState',
  tableName: 'iot_assembly_state',
  columns: {
    ownerId: { type: 'bigint', name: 'owner_id', primary: true },
    revision: { type: 'bigint', name: 'revision', nullable: true },
    enabled: { type: 'boolean', name: 'enabled', nullable: false },
  },
}

/** 现场连接：连接自身也有 enabled，装配与连接任一关掉都是 DISABLED。 */
export const OverviewConnection: ModelDescriptor = {
  name: 'OverviewConnection',
  tableName: 'iot_connection',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    enabled: { type: 'boolean', name: 'enabled', nullable: false },
  },
}

/** 设备 → 连接边，判据与 `/assembly/status` 一致：USES_CONNECTION。 */
export const OverviewRelation: ModelDescriptor = {
  name: 'OverviewRelation',
  tableName: 'base_node_relation',
  columns: {
    fromNodeId: { type: 'bigint', name: 'from_node_id', nullable: false },
    toNodeId: { type: 'bigint', name: 'to_node_id', nullable: false },
    relation: { type: 'varchar', name: 'relation', nullable: true },
  },
}

/** 每条连接的采集循环状态；时间列按文本读，避免 PG 的 Date 丢微秒。 */
export const OverviewCollectionState: ModelDescriptor = {
  name: 'OverviewCollectionState',
  tableName: 'iot_connection_collection_state',
  columns: {
    deviceNodeId: { type: 'bigint', name: 'device_node_id', primary: true },
    connectionId: { type: 'bigint', name: 'connection_id', nullable: true },
    configurationRevision: { type: 'varchar', name: 'configuration_revision', nullable: true },
    nextPollAt: { type: 'varchar', name: 'next_poll_at', nullable: true, readAs: 'text' },
    state: { type: 'varchar', name: 'state', nullable: true },
  },
}

/** 最新快照：异常点位数 = quality != 'OK' 或 error 非空。 */
export const OverviewLatest: ModelDescriptor = {
  name: 'OverviewLatest',
  tableName: 'iot_aggregate_latest',
  columns: {
    propertyId: { type: 'bigint', name: 'property_id', primary: true },
    deviceNodeId: { type: 'bigint', name: 'device_node_id', nullable: true },
    sampledAt: { type: 'varchar', name: 'sampled_at', nullable: true, readAs: 'text' },
    quality: { type: 'varchar', name: 'quality', nullable: true },
    error: { type: 'varchar', name: 'error', nullable: true },
  },
}

/**
 * 故障告警：概览只统计「活跃告警」（`alarm_status IN ('ACTIVE','ACKNOWLEDGED')`）。
 *
 * 与 `iot-alert` 包那份描述符是两份独立的登记（biz 包之间不许互相依赖），列名逐条
 * 照 `information_schema`：本机 wtest 的 `iot_fault_alarm` 实测有 `device_id` /
 * `alarm_status` / `alarm_level` / `tenant_id` / `deleted`，口径与 `iot-alert` 的
 * `countOf` 一致（`deleted <> 1` + 租户等值）。
 *
 * `alarm_level` 按原文分组（`'1'`/`'3'`/`'5'` = 提示 INFO/警告 WARN/错误 ERROR，
 * 历史库里还可能有文本脏值），翻译交给前端按 `iot-alert` 的字典归一。
 */
export const OverviewAlarm: ModelDescriptor = {
  name: 'OverviewAlarm',
  tableName: 'iot_fault_alarm',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: true },
    deviceId: { type: 'bigint', name: 'device_id', nullable: true },
    alarmStatus: { type: 'varchar', name: 'alarm_status', nullable: true },
    alarmLevel: { type: 'varchar', name: 'alarm_level', nullable: true },
  },
}

registerDescriptors([
  OverviewProduct,
  OverviewProductCategory,
  OverviewDevice,
  OverviewDeviceCategory,
  OverviewDeviceCategoryMapping,
  OverviewNode,
  OverviewAssemblyState,
  OverviewConnection,
  OverviewRelation,
  OverviewCollectionState,
  OverviewLatest,
  OverviewAlarm,
])

/** `GET /iot/home/statusCount` 的响应；键与 Kotlin DTO 逐字一致。 */
export interface DeviceStatusCountView {
  readonly total: string
  readonly state0: string
  readonly state1: string
  readonly state2: string
  readonly state3: string
  readonly state4: string
}

/**
 * 活跃告警概览：与设备数据五态是**正交维度**——一台设备可以采集中正常（state1）
 * 但同时有活跃告警，所以不塞进五态，单独成一组。
 *
 * - `activeCount`：未恢复告警条数（`alarm_status IN ('ACTIVE','ACKNOWLEDGED')`）；
 * - `deviceCount`：这些告警涉及的**去重**设备数（`device_id` 为空的行不计）；
 * - `countsByLevel`：按 `alarm_level` 原文分组的告警条数，键通常是 `'1'`/`'3'`/`'5'`。
 */
export interface AlarmOverviewView {
  readonly activeCount: number
  readonly deviceCount: number
  readonly countsByLevel: Readonly<Record<string, number>>
}

/**
 * `GET /iot/home/dashboard` 的响应。
 *
 * `state0..state4` 与 `/statusCount` 的运行时口径逐字一致，页面两处不会打架。
 * 分类计数以**分类名**为键（与旧 Kotlin 的 `productCategoryDeviceCounts` 同口径）；
 * 设备可以多分类，因此各分类之和可能大于总数。
 */
export interface HomeDashboardView {
  readonly productCategoryCount: number
  readonly productCount: number
  readonly deviceCategoryCount: number
  readonly deviceCount: number
  readonly productTodayCount: number
  readonly deviceTodayCount: number
  readonly productCountsByCategory: Readonly<Record<string, number>>
  readonly deviceCountsByCategory: Readonly<Record<string, number>>
  readonly deviceStatus: DeviceStatusCountView
  readonly alarm: AlarmOverviewView
}

/** 单台设备在概览里的归类结果。 */
export type RuntimeStatusClass = 'state0' | 'state1' | 'state2' | 'state3' | 'state4'
