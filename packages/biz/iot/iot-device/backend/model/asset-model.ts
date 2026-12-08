/**
 * 「产品与设备」的响应模型。
 *
 * 这里只描述「数据长什么样」，不含任何库访问 —— 与 Kotlin 的
 * `generated/entity` + `generated/dto` 同一职责。
 *
 * ## 这个文件的形状是**从 182 实测抄下来的**，不是从 Kotlin 源码推的
 *
 * 四组端点（产品 / 设备 / 产品分类 / 设备分类）的响应键序、哪些键「有值才出」、
 * 哪些键「恒出可 null」，全部来自 JVM `:48095` 上逐字段打印的实测（台账 R3.59 有
 * 完整矩阵）。所以：
 *
 * - **可选键一律写 `?: T`**（`exactOptionalPropertyTypes` 下「没这个键」与
 *   「键是 undefined」是两件事，而协议里它们必须区分）；
 * - **恒出但可空的键写 `?: T | null`** —— 类型上没有更精确的表达（TS 无法表达
 *   「键存在且值为 null」与「键缺席」的差别同时保持可选），判据写在 service 的
 *   投影函数里，用例逐字断言键集合；
 * - 编号一律 `string`（19 位雪花号超 2^53，JSON 里只能用字符串）。
 *
 * ## 三处最容易写错的地方（都是实测出来的）
 *
 * 1. **`latitude` / `longitude` 是数字不是字符串**。PG 的列是 `numeric`、`pg` 交回
 *    字符串 `"39.9"`，而 JVM 的 `BigDecimal` 序列化成数字 `39.9`。读侧必须
 *    `Number(...)`，否则前端 `el-input-number` 收到字符串会静默变成 0。
 * 2. **`config` / `displayConfig` 是**归一后**的对象**（见 `normalizeDeviceConfig()`
 *    与 `normalizeDisplayConfig()`）：库里的 JSONB 可能是 `{"a":1}` 这种未知形状，
 *    响应里只剩契约 DTO 认识的键。
 * 3. **graph / tree 节点里的 `category` / `protocol` / `area` 是 id 字符串**，
 *    不是对象；而 page / get 里同名字段是完整对象。同一份实体、两种形状。
 */

/** 条件集合：参数名 → 原始字符串值。解析在 service 里做。 */
export type AssetConditions = Readonly<Record<string, readonly string[]>>

/**
 * `double precision` 列的读侧值：通常是 `number`，但 `Infinity` / `-Infinity` / `NaN`
 * 三个非有限数是**字符串**。
 *
 * 为什么不是 `number`：PG 的 `double precision` 真的能存这三个值（实测直接
 * `update … set rated_current='Infinity'` 落库成功），而 JSON 没有 `Infinity`
 * 字面量 —— Jackson 的 `Double` 序列化出来是带引号的 `"Infinity"`。
 *
 * 只用于 `double precision` 两列（`ratedCurrent` / `topologyLimitCurrent`）。
 * `latitude` / `longitude` 是 `numeric`，不适用：那一档 `'Infinity'` 被 PG 拒绝
 * （`numeric field overflow`）、`'NaN'` 让 JVM 读该行直接 500 —— 详见
 * `grm-asset-read.ts` 的 `doubleOf()`。类型上仍然声明成 `number`
 * （`numeric` 的有限值那部分），不共用这个联合。
 */
export type AssetFiniteNumber = number | 'Infinity' | '-Infinity' | 'NaN'

/** 分页响应。`total` 是字符串（Kotlin `PageResult.total: Long`）。 */
export interface AssetPage<T> {
  readonly list: readonly T[]
  readonly total: string
}

/** 分页范围（Kotlin `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`）。 */
export interface PageRange {
  readonly pageNo: number
  readonly pageSize: number
}

// ------------------------------------------------------------------ 协议

/**
 * `IotProtocol` 的整对象视图（13 键）。
 *
 * 「有值才出」的是 `name` / `protocolKey` / `protocolCategory` / `boundedContext` /
 * `communicationModel` / `pointTerm` / `addressTerm` / `description`；
 * `id` / `createTime` / `protocolType` / `builtin` 恒出（后两个在库里 NOT NULL）。
 *
 * 上一版 README 与实体注释里写的「7 键精简视图」是错的：182 实测
 * `962000003001`（CUSTOM 协议）把 13 键全带出来了。
 */
export interface ProtocolView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly name?: string
  readonly protocolKey?: string
  readonly protocolType?: number
  readonly builtin?: boolean
  readonly protocolCategory?: string
  readonly boundedContext?: string
  readonly communicationModel?: string
  readonly pointTerm?: string
  readonly addressTerm?: string
  readonly description?: string
}

// ------------------------------------------------------------------ 物模型

/** `protocolSpec.modbus`：`offset` 恒在（可 null），未知键丢弃。 */
export interface ThingModelModbusSpec {
  readonly offset: number | null
}

/** `protocolSpec.s7`：四键恒在（可 null），未知键丢弃。 */
export interface ThingModelS7Spec {
  readonly area: string | null
  readonly areaNumber: number | null
  readonly byteOffset: number | null
  readonly bitOffset: number | null
}

/**
 * `protocolSpec`：`modbus` / `s7` 两键**恒在**（各自可 null），未知键丢弃。
 *
 * 实测：库里 `{"a":1}` → 响应 `{"modbus":null,"s7":null}`；库里
 * `{"modbus":{"offset":1},"s7":{"area":"DB","areaNumber":2,"byteOffset":3,"bitOffset":4}}`
 * 原样带出。
 */
export interface ThingModelProtocolSpec {
  readonly modbus: ThingModelModbusSpec | null
  readonly s7: ThingModelS7Spec | null
}

/**
 * 物模型视图（8~12 键）。
 *
 * 四个 `*Spec` 互不相同，**不要**「统一成同一个形状」：
 *
 * | 列 | 响应 |
 * | --- | --- |
 * | `protocolSpec` | 结构化的 `{modbus, s7}`（未知键丢） |
 * | `eventSpec` | 恒 `{}`（DTO 没有可序列化字段） |
 * | `serviceSpec` | `{"value": <DTO 的 value 字段>\|null}` |
 * | `propertySpec` | 恒 `{}` |
 *
 * 实测 `962000003003`（库里 `serviceSpec={"a":1}`）→ `{"value":null}`。
 */
export interface ThingModelView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly accessMode?: string
  readonly dataType?: string
  readonly description?: string
  readonly identifier?: string
  readonly name?: string
  readonly type?: string
  readonly unit?: string
  readonly protocolSpec?: ThingModelProtocolSpec
  readonly eventSpec?: Readonly<Record<string, never>>
  readonly serviceSpec?: { readonly value: unknown }
  readonly propertySpec?: Readonly<Record<string, never>>
}

// ------------------------------------------------------------------ 分类

/** 分类行。产品分类多一个 `sort`（设备分类没有这一列）。 */
export interface CategoryView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly sort?: number
}

/** 树节点：`children` 恒在（空数组），与 `CategorySource` 的 el-tree 对接。 */
export interface CategoryTreeNode extends CategoryView {
  readonly children: CategoryTreeNode[]
}

/**
 * `GET /iot/device/nodeType` 的节点：供电拓扑的设备类型树。
 *
 * 与 `CategoryTreeNode` 不是同一族：这一棵树是**静态枚举**投影（`PowerTopologyCategoryType`
 * 的 `substation → low_voltage → {switch, cable, cabinet}`），节点只有 `code` / `desc`
 * 两格加 `children`，没有分类的 `id` / `namespace` / `nodeType`。叶子也必须带
 * `children: []` —— 实测 JVM 响应里五个节点都带这一格，省掉会让前端树控件多一层判空。
 */
export interface DeviceNodeTypeNodeView {
  readonly code: string
  readonly desc: string
  readonly children: readonly DeviceNodeTypeNodeView[]
}

// ------------------------------------------------------------------ 设备配置

/** `config.modbus`：四键恒在；数值一律转**字符串**（`502` → `"502"`）。 */
export interface DeviceModbusConfigView {
  readonly host: string | null
  readonly port: string | null
  readonly unitId: string | null
  readonly baseAddress: string | null
}

/** `config.s7`：三键恒在；`port` 也转字符串。 */
export interface DeviceS7ConfigView {
  readonly ip: string | null
  readonly port: string | null
  readonly plcType: string | null
}

/** `config`：只保留 `modbus` / `s7` 两键（未知键丢），键序 `modbus` 在前。 */
export interface DeviceConfigView {
  readonly modbus: DeviceModbusConfigView | null
  readonly s7: DeviceS7ConfigView | null
}

/**
 * `displayConfig` 的一个坐标：有限数是 `number`，非有限数是 JVM 读回时的字符串。
 *
 * `{"type":"2d","x":"NaN"}` 在 JVM 上收下并写成 `Double.NaN`；`jsonb` 读回时
 * Jackson 把 `NaN` 渲染成**字符串**（`:48099` 实测 `{"x":"NaN"}`）。`Infinity` /
 * `-Infinity` 同理。TS 侧沿用这个形状：写侧把这些字符串原样收下，读侧认回字符串。
 */
export type DeviceDisplayCoordinate = number | 'NaN' | 'Infinity' | '-Infinity' | null

/** `displayConfig.twoDimensional`：四键恒在，有限数值是 `number`。 */
export interface DeviceTwoDimensionalView {
  readonly x: DeviceDisplayCoordinate
  readonly y: DeviceDisplayCoordinate
  readonly height: DeviceDisplayCoordinate
  readonly width: DeviceDisplayCoordinate
}

/** `displayConfig.threeDimensional`：五键恒在。 */
export interface DeviceThreeDimensionalView {
  readonly x: DeviceDisplayCoordinate
  readonly y: DeviceDisplayCoordinate
  readonly z: DeviceDisplayCoordinate
  readonly angle: DeviceDisplayCoordinate
  readonly moduleName: string | null
}

/**
 * `displayConfig`：`twoDimensional` / `threeDimensional` 两键**在前且恒在**，
 * **未知顶层键保留在后面**（与 `config` 不同 —— 那个丢未知键）。
 *
 * 库里的 tagged 形状（`{"type":"2d"}` / `{"type":"3d"}`）在读出前就折叠成这个形状，
 * `type` 键不会出现在视图里 —— 与 JVM 反序列化器的行为一致。
 */
export interface DisplayConfigView {
  readonly twoDimensional: DeviceTwoDimensionalView | null
  readonly threeDimensional: DeviceThreeDimensionalView | null
  readonly [extra: string]: unknown
}

// ------------------------------------------------------------------ 地区

/** `system_area` 的响应形状（5 键，`id` 在前）。 */
export interface AreaView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly name?: string
  readonly type?: number
}

// ------------------------------------------------------------------ 产品

/**
 * 产品行（`page` / `get` / `simple-list` 共用）。
 *
 * 键序与「有值才出」照 182 实测（31 键的最全样例见台账 R3.59 §4.1）。
 * 注意这里**没有** `updater` / `creator` / `deleted` —— 那三个键只在
 * graph / tree 的节点投影里出现（同一实体、两种形状）。
 */
export interface ProductView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly description?: string
  readonly remark?: string
  readonly tenantId?: string
  readonly authType?: number
  readonly config?: string
  readonly dataFormat?: number
  readonly icon?: string
  readonly image?: string
  readonly manufacturer?: string
  readonly model?: string
  readonly netType?: number
  readonly productKey?: string
  readonly state?: number
  readonly useScenarios?: string
  /** 仅当 `protocolId` 能查出协议行时出现（`[默认协议] + 边协议`，去重保首次）。 */
  readonly allProtocols?: readonly ProtocolView[]
  /** `@Formula deviceCount`：设备台数，**不过滤 deleted**（实测 3 台含一条已删）。 */
  readonly deviceCount?: number
  readonly category?: CategoryView
  readonly protocol?: ProtocolView
  readonly thingModels?: readonly ThingModelView[]
  readonly devices?: readonly DeviceBriefView[]
  readonly protocols?: readonly ProtocolView[]
  readonly categoryId?: string | null
  readonly protocolId?: string | null
  readonly thingModelIds?: readonly string[]
  readonly deviceIds?: readonly string[]
  readonly protocolIds?: readonly string[]
}

/**
 * 产品 `devices[]` 的元素：设备读侧的「有值才出」标量，**不含**关联
 * （无 `allProtocols` / `thingModels` / `categories` / `product` / `area`）。
 *
 * 实测 `devFull` 在这里是 27 键，含归一后的 `config` / `displayConfig`。
 * `999000000777` 这条 `deleted = 1` 的行也在里面 —— `deviceCount` 与 `devices`
 * 都不过滤 `deleted`（JVM 的 `@Formula devices` 就是 `product.devices`）。
 */
export interface DeviceBriefView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly status?: number
  readonly tenantId?: string
  readonly activeTime?: string
  readonly address?: string
  readonly deviceKey?: string
  readonly deviceStatus?: string
  readonly image?: string
  readonly industryType?: string
  readonly installDate?: string
  readonly keepaliveTime?: number
  readonly latitude?: number
  readonly longitude?: number
  readonly offlineTime?: string
  readonly onlineTime?: string
  readonly ratedCurrent?: AssetFiniteNumber
  readonly rulePlanId?: string
  readonly serialNumber?: string
  readonly topologyLimitCurrent?: AssetFiniteNumber
  readonly videoUrl?: string
  readonly config?: DeviceConfigView
  readonly displayConfig?: DisplayConfigView
}

/**
 * 设备 `product` 关联对象：**产品读侧去掉** `categoryId` / `deviceCount` /
 * `devices` / `allProtocols` / `category`，其余保留。
 *
 * 实测「产品1」：`description: ""`、`remark: ""` 是**空串**（不是键缺席），
 * 因为这两列在库里是 `''` —— 「有值才出」只判 null，不判真值。
 */
export interface DeviceProductView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly description?: string
  readonly remark?: string
  readonly tenantId?: string
  readonly authType?: number
  readonly config?: string
  readonly dataFormat?: number
  readonly icon?: string
  readonly image?: string
  readonly manufacturer?: string
  readonly model?: string
  readonly netType?: number
  readonly productKey?: string
  readonly state?: number
  readonly useScenarios?: string
  readonly protocol?: ProtocolView
  readonly thingModels?: readonly ThingModelView[]
  readonly protocols?: readonly ProtocolView[]
  readonly protocolId?: string | null
  readonly thingModelIds?: readonly string[]
  readonly protocolIds?: readonly string[]
}

/**
 * 设备行（`page` / `get` / `simple-list` 共用）。
 *
 * 键序与「有值才出」照 182 实测（39 键的最全样例见台账 R3.59 §4.2）。
 */
export interface DeviceView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly status?: number
  readonly tenantId?: string
  readonly activeTime?: string
  readonly address?: string
  readonly deviceKey?: string
  readonly deviceStatus?: string
  readonly image?: string
  readonly industryType?: string
  readonly installDate?: string
  readonly keepaliveTime?: number
  readonly latitude?: number
  readonly longitude?: number
  readonly offlineTime?: string
  readonly onlineTime?: string
  readonly ratedCurrent?: AssetFiniteNumber
  readonly rulePlanId?: string
  readonly serialNumber?: string
  readonly topologyLimitCurrent?: AssetFiniteNumber
  readonly videoUrl?: string
  readonly config?: DeviceConfigView
  readonly displayConfig?: DisplayConfigView
  /** merge([product.protocol], product.protocols, device.protocols)，去重保首次。 */
  readonly allProtocols?: readonly ProtocolView[]
  /** merge(product.thingModels, device.thingModels)，键 `(type, identifier)`，设备覆盖产品。 */
  readonly allThingModels?: readonly ThingModelView[]
  readonly categories?: readonly CategoryView[]
  readonly product?: DeviceProductView
  readonly area?: AreaView
  readonly thingModels?: readonly ThingModelView[]
  readonly protocols?: readonly ProtocolView[]
  readonly categoryIds?: readonly string[]
  readonly productId?: string | null
  readonly areaId?: string | null
  readonly thingModelIds?: readonly string[]
  readonly protocolIds?: readonly string[]
}

// ------------------------------------------------------------------ 图与树

/** 一张关系图的一条边（`base_node_relation` 的子集，键序照实测）。 */
export interface GraphRelationView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly graphVersion: number
  readonly fromNodeId: string
  readonly toNodeId: string
  readonly relation?: string
}

/**
 * 图节点：实体整行投影 + 派生 id 键。
 *
 * 用 `Record<string, unknown>` 而不是逐字段接口：四组端点（产品 / 设备 /
 * 产品分类 / 设备分类）共用这一个形状，而它们的字段集合不同；逐字段声明会让
 * 「分类节点不该有 config」这类事实变成四个几乎一样的接口。
 * 键序由 service 的投影函数决定（照实体列序 + Jimmer 属性序）。
 */
export type GraphNodeView = Readonly<Record<string, unknown>>

/** `GET …/graph` 的响应体。`namespace` / `graphId` 缺省是 `null`（不是缺席）。 */
export interface GraphPayload {
  readonly namespace: string | null
  readonly graphId: string | null
  readonly graphVersion: number
  readonly nodes: readonly GraphNodeView[]
  readonly relations: readonly GraphRelationView[]
}

/** `GET …/tree` 的节点：图节点平铺 + `children`（恒在）。 */
export interface AssetTreeNodeView extends Readonly<Record<string, unknown>> {
  readonly children: readonly AssetTreeNodeView[]
}

/**
 * `graph` / `tree` 的查询参数。
 *
 * `namespace` / `graphId` 传了才过滤（空串是「过滤空串」，实测 0 行）；
 * `graphVersion` 缺省 = 边最大版本，无边 → 1；`graphId` 缺省只认
 * `graph_id IS NULL`；`relation` 传了才过滤。
 */
export interface GraphQuery {
  readonly namespace?: string
  readonly graphId?: string
  readonly graphVersion?: number
  readonly relation?: string
  /** 租户号的十进制文本；19 位值不得经过 `Number()`。 */
  readonly tenantId?: string | null
}

/** `GET …/tree` 的查询参数（图参数 + 两个投影参数）。 */
export interface GraphTreeQuery extends GraphQuery {
  readonly keyword?: string
  /** 类型流：可重复键，元素里再按逗号拆（Kotlin `flatMap { it.split(',') }`）。 */
  readonly nodeTypeFlow?: readonly string[]
}

/** 分类树的查询参数（`GET /iot/{product,device}-category/tree`）。 */
export type CategoryTreeQuery = GraphTreeQuery

// ------------------------------------------------------------------ 写侧入参

/** 树移动入参（`PUT /move`）。 */
export interface TreeMoveInput {
  readonly sourceId: string
  readonly targetId: string
  readonly dropType: 'before' | 'after' | 'inner'
}

/** 改父级入参（`PUT /change-parent`）。`parentId: null` 表示挂到根。 */
export interface TreeParentInput {
  readonly nodeId: string
  readonly parentId?: string | null
}

/** 四组端点共用的一族名字（避免各处再抄一遍字面量）。 */
export type AssetKind = 'product' | 'device' | 'product-category' | 'device-category'

/** 分类两组的简写。 */
export type CategoryKind = 'product' | 'device'

// ------------------------------------------------------------- 供电拓扑六端点

/**
 * `GET /iot/device/topology` 的一台设备。
 *
 * 27 个标量 + `categories` + `categoryIds`（实测最全样例 29 键）。键序与
 * {@link DeviceBriefView} **逐字相同**，末尾追加两个分类键。
 */
export interface DeviceTopologyDeviceView extends DeviceBriefView {
  readonly categories: readonly CategoryView[]
  readonly categoryIds: readonly string[]
}

/** `GET /iot/device/topology` 的一个节点：设备 + 两侧邻居。 */
export interface DeviceTopologyNodeView {
  readonly device: DeviceTopologyDeviceView
  readonly parentDevices: readonly DeviceTopologyDeviceView[]
  readonly childrenDevices: readonly DeviceTopologyDeviceView[]
}

/**
 * 拓扑关系：比 {@link GraphRelationView} 多一个 `graphId`，且键序不同。
 *
 * 实测 7 键，`graphId` 在 `graphVersion` **之前**；`graphId` 为 `NULL` 时键缺席
 * （与其余可空列同一条 NON_NULL 规则，已用 `graph_id IS NULL` 的边实测）。
 */
export interface DeviceTopologyRelationView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly graphId?: string
  readonly graphVersion: number
  readonly fromNodeId: string
  readonly toNodeId: string
  readonly relation?: string
}

/** `GET /iot/device/topology` 的响应体。 */
export interface DeviceTopologyGraphView {
  readonly nodes: readonly DeviceTopologyNodeView[]
  readonly relations: readonly DeviceTopologyRelationView[]
}

/**
 * `GET /iot/device/treeWithDevice` 的一个节点。
 *
 * 17 个键**全部恒在**（与拓扑图的 NON_NULL 相反）：可空值显式输出 `null`。
 * `id` 是路径串 `device:<id>/<id>/…`，所以多父节点在树上出现多次、各自一条路径。
 */
export interface DeviceTreeNodeView {
  readonly id: string
  readonly pid: string | null
  readonly name: string
  readonly deviceId: string
  readonly parentDeviceId: string | null
  readonly categories: readonly CategoryView[]
  readonly canDeleteFlag: boolean
  readonly canAddRuleFlag: boolean
  readonly selectable: boolean
  readonly deviceKey: string | null
  readonly serialNumber: string | null
  readonly deviceWorkStatus: string | null
  readonly limitCurrent: AssetFiniteNumber | null
  readonly address: string | null
  readonly breadcrumbs: readonly string[]
  readonly breadcrumbIds: readonly string[]
  readonly children: readonly DeviceTreeNodeView[]
}

/** `GET /iot/device/treeWithDevice` 的查询参数。 */
export interface DeviceTreeQuery {
  readonly rulePlanId?: string | null
  readonly categoryType?: string | null
  readonly selectParentMode: boolean
  readonly keyword?: string | null
  readonly relation?: string | null
}

/** `DELETE /iot/device/topology-node` 的查询参数。 */
export interface DeviceTopologyDeleteQuery {
  readonly deviceId: string
  readonly rulePlanId?: string | null
  readonly parentDeviceId?: string | null
  readonly relation?: string | null
}

/**
 * `POST` / `PUT /iot/device/topology-node` 的请求体（九个字段）。
 *
 * 全部可空：`rulePlanId` / `categoryId` / `deviceId` 是十进制字符串（19 位不过
 * `Number`），`limitCurrent` 是 `Double?`（`NaN` / `±Infinity` 有专门判据）。
 */
export interface DeviceTopologyNodeInput {
  readonly rulePlanId?: string | null
  readonly deviceId?: string | null
  readonly categoryId?: string | null
  readonly nodeType?: string | null
  readonly deviceIds?: string | null
  readonly name?: string | null
  readonly pid?: string | null
  readonly limitCurrent?: number | null
  readonly relation?: string | null
}

/** `POST /iot/device/fast-node` 的请求体（`rulePlanId` 是 NON_NULL `Long`）。 */
export interface FastTopologyInput {
  readonly rulePlanId: string
}
