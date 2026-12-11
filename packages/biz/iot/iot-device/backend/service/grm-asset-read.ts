/**
 * 「产品与设备」四组端点的**读侧**。
 *
 * ## 这一层的形状从哪来
 *
 * 响应键序、哪些键「有值才出」、哪些「恒出可 null」，全部来自 JVM `:48095` 上逐字段
 * 打印的实测（台账 R3.59 §4 有完整矩阵）。Jimmer 的 `@Formula` / `@ManyToMany` /
 * `@Serialized` 三种属性在这里各自对应一段手写投影：
 *
 * | Jimmer | 这里 |
 * | --- | --- |
 * | `category` / `protocol` / `area`（`@ManyToOne`，FK 是 `ForeignKeyType.FAKE`） | 一次 `in (…)` 批量取，再按 id 拼 |
 * | `thingModels` / `protocols`（`@ManyToMany`） | 关联表 `in (…)` → 目标表 `in (…)`，顺序按目标表返回序 |
 * | `devices`（`@OneToMany mappedBy="product"`） | 视图 `iot_device_product_link` 反查 |
 * | `allProtocols`（`@Formula`） | merge([默认协议], 边协议, …)，按 id 去重保首次 |
 * | `allThingModels`（`@Formula`） | merge(产品物模型, 设备物模型)，键 `(type, identifier)`，设备覆盖产品 |
 * | `deviceCount`（`@Formula`） | `devices.size`（`deleted <> 1` + 租户，见 `deviceAssociationFilters`） |
 * | `config` / `displayConfig`（`@Serialized`） | 显式归一（见 `asset-model.ts` 的类型注释） |
 *
 * ## 三处不能「顺手优化」的地方
 *
 * 1. **产品的 `allProtocols` 只在默认协议能查出时才出现**：实测 31 行里 26 行没有这个
 *    键，而那 26 行里有 23 行 `protocols[]` 非空。写成「merge 结果非空就出」会让
 *    `r367B` 从 15 键变 16 键。设备的 `allProtocols` / `allThingModels` 相反：**恒出**。
 * 2. **`devices[]` 与 `deviceCount` 的口径是 `deleted <> 1` + 租户**（不是「不过滤」）。
 *    早先这一条写反了：`999000000777` 那一行的 `deleted` 在更早的探针里被从 `1` 改回
 *    `0`，于是「产品1 的 3 台设备里含一台已删除」这个结论其实是假象。182 上逐值重测
 *    （`deleted` 取 `0/1/2/3/9`、租户取 `2002/2003/NULL`）的结论见
 *    `deviceAssociationFilters` 的表格与台账 R3.61。
 * 3. **`productId` 只从视图读**：`iot_device.product_id` 这一列在 PG 上全是 NULL
 *    （实体里也删了它，见 `entities.ts` 的文件头第 2 条）。
 *
 * ## 为什么不是一条大 SQL
 *
 * 每条关系一条 `in (…)` 语句，行数是「本页行数 × 关系数」，而一次分页最多 10~100 行。
 * 换成一条多表 JOIN 要在两种方言各写一遍（含 `jsonb` 与 `TEXT` 的差异），而 Kotlin 侧
 * 本来就是 Jimmer 发多条语句。这里选的是「可读 + 可逐条对拍」，不是「最少往返」。
 *
 * ## 关联元素的顺序
 *
 * `thingModels` / `protocols` / `devices` 的元素顺序 = 目标表的**返回序**（`in (…)`
 * 不带 `order by`，PG 是 `ctid` 物理序、sql.js 是主键序）。Kotlin 那边 Jimmer 的
 * `@ManyToMany` 也是这个形状（按目标表主键查，不按关联表顺序重排）。两种方言之间的
 * 行序差异是已知的，`sqljs` 用例不断言跨行相对顺序。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder, namedResultOf } from '@zjarlin/tgm-ext/backend'
import {
  boolOf,
  dateTimeText,
  entityFilters,
  legacyDateText,
  legacyIdentifier,
  optionalInt,
  optionalText,
  parameterFilters,
  type EntityFilterSpec,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { jsonTokenText } from '@zjarlin/platform-wire/backend'
import { parseJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { dialectOf } from '../sql.ts'
import type {
  AreaView,
  AssetConditions,
  AssetFiniteNumber,
  AssetPage,
  CategoryTreeNode,
  CategoryView,
  DeviceBriefView,
  DeviceConfigView,
  DeviceNodeTypeNodeView,
  DeviceProductView,
  DeviceView,
  DisplayConfigView,
  DeviceDisplayCoordinate,
  GraphPayload,
  GraphQuery,
  GraphRelationView,
  GraphTreeQuery,
  ProductView,
  ProtocolView,
  ThingModelProtocolSpec,
  ThingModelView,
} from '../model/asset-model.ts'
import {
  filterCategoryTree,
  projectCategoryTree,
  type CategoryNodeRow,
} from './category-tree.ts'
import { displayConfigShapeOf, type DisplayConfigShape } from './display-config-shape.ts'
import { filterGraphTree, projectGraphTree, type GraphNodeRow, type GraphTreeNodeView } from './graph-tree.ts'
import '../model/asset-relations.ts'

// ------------------------------------------------------------------ 常量

const PRODUCT = 'IotProduct'
const DEVICE = 'IotDevice'
const PRODUCT_CATEGORY = 'IotProductCategory'
const DEVICE_CATEGORY = 'IotDeviceCategory'
const PROTOCOL = 'IotProtocol'
const THING_MODEL = 'IotThingModel'
const RELATION = 'BaseNodeRelation'
const MAPPING = 'DeviceCategoryMapping'
const PRODUCT_PROTOCOL_LINK = 'IotProductProtocolLink'
const PRODUCT_THING_MODEL_LINK = 'IotProductThingModelLink'
const DEVICE_PROTOCOL_LINK = 'IotDeviceProtocolLink'
const DEVICE_THING_MODEL_LINK = 'IotDeviceThingModelLink'
const DEVICE_PRODUCT_LINK = 'IotDeviceProductLinkView'
/**
 * 设备行的 `area` 关联对象。
 *
 * 走本包自己的只读描述符 `IotAreaView`（`model/asset-relations.ts`，表
 * `system_area`），不是系统域的实体 `Area`。两者列集合不同：`Area` 刻意只有
 * `id/name/type/parentId` 四列（`entity-model/backend/entities.ts` 的文件头写了
 * 为什么不能碰 `create_time` 那一族），而设备的 `area` 对象实测要 5 键
 * （`id/createTime/updateTime/name/type`）—— 用 `Area` 会在真库上撞
 * `no such column: create_time`，用 `IotAreaView` 才对。
 */
const AREA = 'IotAreaView'

const ID_ASC: readonly QueryOrder[] = [{ property: 'id', direction: 'asc' }]
const ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/**
 * 逻辑删除的统一判据：`deleted <> 1`。
 *
 * **不是 `deleted = 0`。** 这条在 182 上逐值实测过（产品 / 设备 / 关联对象四类都试了
 * `deleted` 取 `0/1/2/3/9`）：只有 `1` 算删，`2` / `3` / `9` 与 `0` 一样可见。
 * 对应的实体声明是 Jimmer 的 `@LogicalDeleted("1")`，两个常量是同一条语义的两种写法。
 *
 * 之所以不能写 `equals(0)`：本库真实数据里存在 `deleted = 2` / `3` 的行（早前若干轮
 * 探针留下的），它们并非「已删除」—— 按 `= 0` 统计会让 `/iot/device/page` 的 `total`
 * 从 106 掉到 101，`/iot/home/statusCount` 的 `total` 也会少 5。第一轮对拍就是从这里
 * 抓出来的（见台账 R3.61）。
 */
const NOT_DELETED: FieldFilter = { kind: 'notEquals', property: 'deleted', value: 1 }

/** `CrudController` 的「不分页」取值集合（Kotlin `pageSize in (-1, 0, Int.MAX_VALUE)`）。 */
const NO_LIMIT = new Set([-1, 0, 2147483647])

/** `IotCatalogQueryServiceImpl.RECENT_ADDRESS_LIMIT`：最近地址最多回 10 条。 */
const RECENT_ADDRESS_LIMIT = 10

/**
 * 供电拓扑设备类型树：`PowerTopologyCategoryType` 五个枚举值的固定投影。
 *
 * 冻结 Kotlin 的顺序是 `substation → low_voltage → {switch, cable, cabinet}`，
 * 叶子节点同样带 `children` 空数组。写在模块常量里而不是每次请求新建：
 * 它是纯静态字典，构造期建一次即可，也避免调用方误改返回值（类型是 readonly）。
 */
const POWER_TOPOLOGY_NODE_TYPES: readonly DeviceNodeTypeNodeView[] = [
  {
    code: 'substation',
    desc: '变电站',
    children: [
      {
        code: 'low_voltage',
        desc: '低压受总',
        children: [
          { code: 'switch', desc: '刀闸', children: [] },
          { code: 'cable', desc: '电缆', children: [] },
          { code: 'cabinet', desc: '变电柜', children: [] },
        ],
      },
    ],
  },
]

/**
 * 产品读侧投影的**列集合**（顺序即响应键序里的实体段）。
 *
 * 结尾的 `updater` / `creator` / `deleted` 只给 graph 投影用（`ProductView` 自己不含
 * 它们），但同一条投影能同时喂两处，省一次往返。
 */
const PRODUCT_PROPERTIES = [
  'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
  'description', 'remark', 'tenantId',
  'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model',
  'netType', 'productKey', 'state', 'useScenarios',
  'categoryId', 'protocolId',
  'updater', 'creator', 'deleted',
] as const

const DEVICE_PROPERTIES = [
  'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'status', 'tenantId',
  'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType',
  'installDate', 'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime',
  'ratedCurrent', 'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl',
  'config', 'displayConfig', 'areaId',
  'updater', 'creator', 'deleted',
] as const

const PRODUCT_CATEGORY_PROPERTIES = ['id', 'name', 'namespace', 'nodeType', 'sort'] as const
const DEVICE_CATEGORY_PROPERTIES = ['id', 'name', 'namespace', 'nodeType'] as const

const PROTOCOL_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'name', 'protocolKey', 'protocolType', 'builtin',
  'protocolCategory', 'boundedContext', 'communicationModel', 'pointTerm', 'addressTerm',
  'description',
] as const

const THING_MODEL_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'accessMode', 'dataType', 'description', 'identifier',
  'name', 'type', 'unit', 'protocolSpec', 'eventSpec', 'serviceSpec', 'propertySpec',
] as const

const AREA_PROPERTIES = ['id', 'createTime', 'updateTime', 'name', 'type'] as const

const RELATION_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'graphVersion', 'fromNodeId', 'toNodeId', 'relation',
] as const

// ------------------------------------------------------------------ 查询参数判据

/**
 * `?query=` 一族的判据（`queryFields`）。
 *
 * 产品的 `categoryId` 是**主表上的列**（`equals`，不 JOIN）；设备的 `categoryId` /
 * `productId` 是关联条件，走 SQL 手写（见 `deviceFilters()`）。
 *
 * `errorName: 'id'` 是实测的：契约里这两个属性的类型是 `Long`（`@IdView`），Ktor 的
 * 转换失败文案用的是属性名 `id` 而不是参数名 —— `?categoryId=abc` 回
 * `请求参数 id 格式错误`。写成 `categoryId` 会让按文案分支的前端提示错位。
 */
const PRODUCT_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'categoryId', property: 'categoryId', kind: 'long', errorName: 'id' },
  { parameter: 'model', property: 'model', kind: 'text', errorName: 'model' },
]

const DEVICE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'deviceName', property: 'name', kind: 'like', errorName: 'deviceName' },
  { parameter: 'serialNumber', property: 'serialNumber', kind: 'text', errorName: 'serialNumber' },
  // 连接状态：与 `iot-overview` 的 `deviceStatusCount` 同一列、同一四个枚举值。
  // 大小写原样比较（真库里有 `on` / `online` 历史值），不在这里归一。
  { parameter: 'deviceStatus', property: 'deviceStatus', kind: 'text', errorName: 'deviceStatus' },
]

/**
 * 两张主表的 `POST list-by-condition` 判据表。
 *
 * 只登记**参与查询**的标量；其余属性走 `ignored`（形状仍要校验，`thingModelIds: [null]`
 * 是 400），而实体上根本没有的键（`driverBindStatus` / `deviceCount` / `thingValues`）
 * 连 `ignored` 都不登记 —— `entityFilters()` 与 Jimmer 的 `buildCondition` 对未知属性
 * 都是静默跳过。
 *
 * **全部忽略的六个**（实测）：产品 `categoryId` / `protocolId`；设备 `productId` /
 * `areaId`。它们是 `@IdView`，`buildCondition` 明确不展开 —— 也就是说
 * `{"productId": 123}` 在 JVM 上是**返回全部行**，不是过滤。
 */
const PRODUCT_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    namespace: { property: 'namespace', kind: 'text' },
    nodeType: { property: 'nodeType', kind: 'text' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    tenantId: { property: 'tenantId', kind: 'long' },
    description: { property: 'description', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    config: { property: 'config', kind: 'text' },
    icon: { property: 'icon', kind: 'text' },
    image: { property: 'image', kind: 'text' },
    manufacturer: { property: 'manufacturer', kind: 'text' },
    model: { property: 'model', kind: 'text' },
    productKey: { property: 'productKey', kind: 'text' },
    useScenarios: { property: 'useScenarios', kind: 'text' },
    authType: { property: 'authType', kind: 'int' },
    dataFormat: { property: 'dataFormat', kind: 'int' },
    netType: { property: 'netType', kind: 'int' },
    state: { property: 'state', kind: 'int' },
  },
  ignored: {
    updater: 'association', creator: 'association', category: 'association', protocol: 'association',
    thingModels: 'associationlist', devices: 'associationlist', protocols: 'associationlist',
    allProtocols: 'associationlist', thingModelIds: 'longlist', deviceIds: 'longlist',
    protocolIds: 'longlist', categoryId: 'long', protocolId: 'long',
  },
}

const DEVICE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    namespace: { property: 'namespace', kind: 'text' },
    nodeType: { property: 'nodeType', kind: 'text' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    status: { property: 'status', kind: 'int' },
    tenantId: { property: 'tenantId', kind: 'long' },
    address: { property: 'address', kind: 'text' },
    deviceKey: { property: 'deviceKey', kind: 'text' },
    deviceStatus: { property: 'deviceStatus', kind: 'text' },
    industryType: { property: 'industryType', kind: 'text' },
    serialNumber: { property: 'serialNumber', kind: 'text' },
    videoUrl: { property: 'videoUrl', kind: 'text' },
    activeTime: { property: 'activeTime', kind: 'datetime' },
    offlineTime: { property: 'offlineTime', kind: 'datetime' },
    onlineTime: { property: 'onlineTime', kind: 'datetime' },
    installDate: { property: 'installDate', kind: 'localdate' },
    keepaliveTime: { property: 'keepaliveTime', kind: 'int' },
    // 四个 `numeric` / `double precision` 列按 `long` 判据强转（整数文本）。
    // 契约里它们的 `format` 没有小数位说明，Kotlin 侧的 `equals` 也只比整数字面量。
    latitude: { property: 'latitude', kind: 'long' },
    longitude: { property: 'longitude', kind: 'long' },
    ratedCurrent: { property: 'ratedCurrent', kind: 'long' },
    topologyLimitCurrent: { property: 'topologyLimitCurrent', kind: 'long' },
    rulePlanId: { property: 'rulePlanId', kind: 'long' },
  },
  ignored: {
    updater: 'association', creator: 'association', product: 'association', area: 'association',
    categories: 'associationlist', thingModels: 'associationlist', protocols: 'associationlist',
    allProtocols: 'associationlist', allThingModels: 'associationlist',
    categoryIds: 'longlist', thingModelIds: 'longlist', protocolIds: 'longlist',
    productId: 'long', areaId: 'long',
  },
}

const PRODUCT_CATEGORY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    namespace: { property: 'namespace', kind: 'text' },
    nodeType: { property: 'nodeType', kind: 'text' },
    sort: { property: 'sort', kind: 'int' },
  },
  ignored: {},
}

const DEVICE_CATEGORY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    namespace: { property: 'namespace', kind: 'text' },
    nodeType: { property: 'nodeType', kind: 'text' },
  },
  ignored: {},
}

// ------------------------------------------------------------------ 行类型

interface ProductRow {
  readonly id: unknown
  readonly name?: unknown
  readonly namespace?: unknown
  readonly nodeType?: unknown
  readonly createTime?: unknown
  readonly updateTime?: unknown
  readonly description?: unknown
  readonly remark?: unknown
  readonly tenantId?: unknown
  readonly authType?: unknown
  readonly config?: unknown
  readonly dataFormat?: unknown
  readonly icon?: unknown
  readonly image?: unknown
  readonly manufacturer?: unknown
  readonly model?: unknown
  readonly netType?: unknown
  readonly productKey?: unknown
  readonly state?: unknown
  readonly useScenarios?: unknown
  readonly categoryId?: unknown
  readonly protocolId?: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
}

interface DeviceRow {
  readonly id: unknown
  readonly name?: unknown
  readonly namespace?: unknown
  readonly nodeType?: unknown
  readonly createTime?: unknown
  readonly updateTime?: unknown
  readonly status?: unknown
  readonly tenantId?: unknown
  readonly activeTime?: unknown
  readonly address?: unknown
  readonly deviceKey?: unknown
  readonly deviceStatus?: unknown
  readonly image?: unknown
  readonly industryType?: unknown
  readonly installDate?: unknown
  readonly keepaliveTime?: unknown
  readonly latitude?: unknown
  readonly longitude?: unknown
  readonly offlineTime?: unknown
  readonly onlineTime?: unknown
  readonly ratedCurrent?: unknown
  readonly rulePlanId?: unknown
  readonly serialNumber?: unknown
  readonly topologyLimitCurrent?: unknown
  readonly videoUrl?: unknown
  readonly config?: unknown
  readonly displayConfig?: unknown
  readonly areaId?: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
}

interface CategoryRow {
  readonly id: unknown
  readonly name?: unknown
  readonly namespace?: unknown
  readonly nodeType?: unknown
  readonly sort?: unknown
}

/** 任意一张表的原始行（协议 / 物模型 / 地区 / 边）。 */
type Row = Readonly<Record<string, unknown>>

// ------------------------------------------------------------------ 服务

@Single()
export class GrmAssetReadService {
  constructor(@inject(GRM_DB) private readonly db: Db) {}

  // ---------------------------------------------------------------- 产品

  async productPage(
    pageNo: number,
    pageSize: number,
    conditions: AssetConditions = {},
    tenantId: string | null = null,
  ): Promise<AssetPage<ProductView>> {
    return this.page<ProductRow, ProductView>(
      PRODUCT,
      PRODUCT_PROPERTIES,
      productFilters(conditions, tenantId),
      pageNo,
      pageSize,
      (rows) => decorateProducts(this.db, rows, tenantId),
    )
  }

  /**
   * `GET …/product/get?id=`
   *
   * `id` **必须显式拼成条件**，不能靠 `productFilters({ id: [id] })`：那个函数只认
   * `PRODUCT_QUERY_FIELDS` 里登记的参数（`name` / `categoryId` / `model`），`id`
   * 不在其中 —— 传进去会被**静默丢弃**，于是这条读退化成「该租户的第一行」。
   * 症状与真实缺陷都很难看：`?id=2126779607663988736` 回的是
   * `2126533990593286144`（`id desc` 的末行），HTTP 200、`code: 0`，前端只会觉得
   * 「点详情打开的是别的产品」。
   */
  async productGet(id: string, tenantId: string | null = null): Promise<ProductView | null> {
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'id', value: id },
      ...productFilters({}, tenantId),
    ]
    const rows = await this.list<ProductRow>(PRODUCT, PRODUCT_PROPERTIES, filters)
    return (await decorateProducts(this.db, rows, tenantId))[0] ?? null
  }

  /**
   * 六个「简单列表」别名共用的一条。
   *
   * **不排序**：Kotlin 的 `list()` 是 `createQuery { select(...) }` 不带 `orderBy`，
   * PG 交回的是物理序。实测产品 `simple-list` 与 `page` 的首行不同（前者按插入序，
   * 后者 `id desc`）。写上 `id desc` 会让六个别名与 `page` 变成同一条路径 ——
   * 看起来更整齐，但它不是 JVM 的行为。
   */
  async productSimpleList(
    conditions: AssetConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly ProductView[]> {
    const rows = await this.list<ProductRow>(PRODUCT, PRODUCT_PROPERTIES, productFilters(conditions, tenantId))
    return await decorateProducts(this.db, rows, tenantId)
  }

  async productListByCondition(
    body: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly ProductView[]> {
    const rows = await this.list<ProductRow>(
      PRODUCT,
      PRODUCT_PROPERTIES,
      productFilters({}, tenantId).concat(entityFilters(body, PRODUCT_ENTITY_SPEC)),
      ID_DESC,
    )
    return await decorateProducts(this.db, rows, tenantId)
  }

  // ---------------------------------------------------------------- 设备

  async devicePage(
    pageNo: number,
    pageSize: number,
    conditions: AssetConditions = {},
    tenantId: string | null = null,
  ): Promise<AssetPage<DeviceView>> {
    return this.page<DeviceRow, DeviceView>(
      DEVICE,
      DEVICE_PROPERTIES,
      await this.deviceFilters(conditions, tenantId),
      pageNo,
      pageSize,
      (rows) => decorateDevices(this.db, rows, tenantId),
    )
  }

  /** `GET …/device/get?id=` —— `id` 为什么要显式拼，见 `productGet()` 的注释。 */
  async deviceGet(id: string, tenantId: string | null = null): Promise<DeviceView | null> {
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'id', value: id },
      ...(await this.deviceFilters({}, tenantId)),
    ]
    const rows = await this.list<DeviceRow>(DEVICE, DEVICE_PROPERTIES, filters)
    return (await decorateDevices(this.db, rows, tenantId))[0] ?? null
  }

  async deviceSimpleList(
    conditions: AssetConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly DeviceView[]> {
    const rows = await this.list<DeviceRow>(DEVICE, DEVICE_PROPERTIES, await this.deviceFilters(conditions, tenantId))
    return await decorateDevices(this.db, rows, tenantId)
  }

  async deviceListByCondition(
    body: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly DeviceView[]> {
    const rows = await this.list<DeviceRow>(
      DEVICE,
      DEVICE_PROPERTIES,
      (await this.deviceFilters({}, tenantId)).concat(entityFilters(body, DEVICE_ENTITY_SPEC)),
      ID_DESC,
    )
    return await decorateDevices(this.db, rows, tenantId)
  }

  /**
   * `GET /iot/device/nodeType` —— 供电拓扑的设备类型树。
   *
   * 冻结实现 `IotCatalogQueryServiceImpl.findPowerTopologyCategoryTypeTree()` 不读库：
   * 它把 `PowerTopologyCategoryType` 枚举投影成固定三层，叶子也带 `children = []`。
   * 这里照抄同一棵树（实测 JVM 响应逐字节一致），**不要**改成查 `iot_device.node_type`
   * —— 那是实例的类型值，不是可选项字典。
   */
  deviceNodeTypeTree(): readonly DeviceNodeTypeNodeView[] {
    return POWER_TOPOLOGY_NODE_TYPES
  }

  /**
   * `GET /iot/device/recent-addresses` —— 最近使用的设备地址（去重，最多 10 条）。
   *
   * ## 口径（照冻结 Kotlin 的三条判据）
   *
   * 1. `address IS NOT NULL AND address <> ''`：空串与 NULL 都不进候选；
   * 2. 按 `address` 分组去重，每条只出现一次；
   * 3. 顺序是 `MAX(update_time) DESC, MAX(create_time) DESC` —— 注意是**分组后的
   *    最大值**，不是单行时间；同一地址有多台设备时，用最近那台的时间排位。
   *
   * ## 租户
   *
   * 冻结实现的查询体里没有 `tenant_id`，但 Jimmer 的全局 `TenantFilter`
   * （`KShardingFilter<BaseTenant>`）会给每条 `BaseTenant` 查询自动补上
   * `tenant_id = visitTenantId`。实测同一个库换 `tenant-id` 头会得到
   * `AuthorizationException: 您无权访问该租户的数据`，而不是别的租户的地址 ——
   * 所以这里必须显式带租户谓词，否则 TS 会跨租户泄露现场地址。
   *
   * ## 为什么 `deleted` 不加过滤
   *
   * 冻结实现没有对 `deleted` 加判据，Jimmer 的 `@LogicalDeleted("1")` 只影响
   * **按 id 读写**与显式查询，这条聚合查询不带它；实测地址 `a` 同时存在
   * `deleted = 1` 与 `0` 的行，它仍出现在结果里。这里照抄，**不**顺手补
   * `deleted <> 1` —— 那会让「刚删掉的旧地址」从下拉框里消失，与基线不同。
   *
   * ## 方言
   *
   * 聚合与 `ORDER BY MAX(...)` 是 `queries()` 端口表达不了的形状，所以走参数化裸 SQL。
   * 时间列在 PG 是 `timestamp`、在 sql.js 是毫秒整数或墙钟文本；`MAX()` 对三者都
   * 保序可比（文本形态是 ISO 墙钟，字典序即时间序），因此不需要 `epochMillisSql`。
   * 租户值经 `SqlBindings` 绑定；`LIMIT` 用模块常量字面量拼入（不是用户输入，也不接受参数）。
   */
  async deviceRecentAddresses(tenantId: string | null = null): Promise<readonly string[]> {
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const scope = tenantId === null
      ? ''
      : ` AND ${dialect.idEquals('tenant_id', tenantId, bindings)}`
    const rows = namedResultOf<{ readonly address: unknown }>(await this.db.client().rawSql(
      `SELECT address FROM iot_device`
      + ` WHERE address IS NOT NULL AND address <> ''${scope}`
      + ` GROUP BY address`
      + ` ORDER BY MAX(update_time) DESC, MAX(create_time) DESC`
      + ` LIMIT ${RECENT_ADDRESS_LIMIT}`,
      bindings.bindings,
    ))
    const addresses: string[] = []
    for (const row of rows.rows) {
      const address = optionalText(row.address)
      if (address !== undefined) addresses.push(address)
    }
    return addresses
  }

  // ---------------------------------------------------------------- 分类

  async categoryPage(kind: 'product' | 'device', pageNo: number, pageSize: number): Promise<AssetPage<CategoryView>> {
    const [model, properties] = categoryTableOf(kind)
    return this.page<CategoryRow, CategoryView>(
      model,
      properties,
      [],
      pageNo,
      pageSize,
      (rows) => rows.map(categoryViewOf),
    )
  }

  /** 分类也**不排序**（`list()` 不带 `orderBy`；实测与 `page` 的顺序不同）。 */
  async categorySimpleList(kind: 'product' | 'device'): Promise<readonly CategoryView[]> {
    const [model, properties] = categoryTableOf(kind)
    const rows = await this.list<CategoryRow>(model, properties, [])
    return rows.map(categoryViewOf)
  }

  async categoryListByCondition(
    kind: 'product' | 'device',
    body: Readonly<Record<string, unknown>>,
  ): Promise<readonly CategoryView[]> {
    const [model, properties] = categoryTableOf(kind)
    const spec = kind === 'product' ? PRODUCT_CATEGORY_SPEC : DEVICE_CATEGORY_SPEC
    const rows = await this.list<CategoryRow>(model, properties, entityFilters(body, spec), ID_DESC)
    return rows.map(categoryViewOf)
  }

  async categoryGet(kind: 'product' | 'device', id: string): Promise<CategoryView | null> {
    const [model, properties] = categoryTableOf(kind)
    const rows = await this.list<CategoryRow>(model, properties, [{ kind: 'equals', property: 'id', value: id }])
    return rows[0] === undefined ? null : categoryViewOf(rows[0])
  }

  // ---------------------------------------------------------------- 图与树

  /**
   * `GET …/graph`（四组共用）。
   *
   * 节点集合的判据分两族（实测）：
   *
   * | | 产品 / 设备 | 两个分类 |
   * | --- | --- | --- |
   * | `deleted = 0` | 有 | **没有**（分类表连 `deleted` 列都被删了） |
   * | `tenant_id` | 有 | **没有**（分类表没有租户列） |
   * | `namespace` | 传了才过滤 | 同左 |
   *
   * 成员之外**不再筛**：`relation: 'contains'` 之类的参数只作用于边，不影响节点集
   * （实测 `?relation=contains` 的产品图节点数仍是 146）。
   */
  async graph(kind: AssetKindName, query: GraphQuery = {}): Promise<GraphPayload> {
    const { model, properties, scoped } = graphTableOf(kind)
    const filters: FieldFilter[] = []
    if (query.namespace !== undefined) filters.push({ kind: 'equals', property: 'namespace', value: query.namespace })
    if (scoped) {
      filters.push(NOT_DELETED)
      if (query.tenantId !== null && query.tenantId !== undefined) {
        filters.push({ kind: 'equals', property: 'tenantId', value: String(query.tenantId) })
      }
    }
    const rows = await this.list<Row>(model, properties, filters, nodeOrdersOf(kind))
    const ids = rows.map((row) => String(row.id))
    const relations = await this.relations({
      ...(query.graphId === undefined ? {} : { graphId: query.graphId }),
      ...(query.graphVersion === undefined ? {} : { graphVersion: query.graphVersion }),
      ...(query.relation === undefined ? {} : { relation: query.relation }),
      nodeIds: ids,
    })
    const version = resolveGraphVersion(relations, query.graphVersion)
    return {
      namespace: query.namespace ?? null,
      graphId: query.graphId ?? null,
      graphVersion: version,
      nodes: rows.map((row) => graphNodeOf(row, kind)),
      relations: relations
        .filter((row) => (intOf(row.graphVersion) ?? 1) === version)
        .map((row) => relationViewOf(row)),
    }
  }

  /**
   * `GET …/tree`（四组共用）。
   *
   * 节点集与边的取法与 {@link graph} **逐字相同**，差别只在最后一步投影：
   * 产品/设备走泛化的 `graph-tree.ts`，两个分类走钉住 26 条用例的 `category-tree.ts`。
   * 两条路的语义一致（版本收敛 / 去重 / 防环 / 两段根 / 排序 / 类型流 / 关键词），
   * 分开的理由见 `graph-tree.ts` 的文件头。
   */
  async tree(
    kind: AssetKindName,
    query: GraphTreeQuery = {},
  ): Promise<readonly Readonly<Record<string, unknown>>[]> {
    const payload = await this.graph(kind, query)
    const edges = payload.relations.map((relation) => ({
      fromNodeId: relation.fromNodeId,
      toNodeId: relation.toNodeId,
      graphVersion: relation.graphVersion,
    }))
    const project = (rows: readonly GraphNodeRow[]): readonly GraphTreeNodeView[] =>
      projectGraphTree(rows, edges, {
        ...(query.namespace === undefined ? {} : { namespace: query.namespace }),
        ...(query.nodeTypeFlow === undefined ? {} : { nodeTypeFlow: query.nodeTypeFlow }),
      })
    if (kind === 'product-category' || kind === 'device-category') {
      const projected = projectCategoryTree(
        payload.nodes as unknown as readonly CategoryNodeRow[],
        edges,
        {
          ...(query.namespace === undefined ? {} : { namespace: query.namespace }),
          ...(query.nodeTypeFlow === undefined ? {} : { nodeTypeFlow: query.nodeTypeFlow }),
        },
      )
      return filterCategoryTree(projected, query.keyword) as unknown as readonly Readonly<Record<string, unknown>>[]
    }
    return filterGraphTree(
      project(payload.nodes as unknown as readonly GraphNodeRow[]),
      query.keyword,
    ) as readonly Readonly<Record<string, unknown>>[]
  }

  /** 分类树（`GET /iot/{product,device}-category/tree`）。 */
  async categoryTree(
    kind: 'product' | 'device',
    query: GraphTreeQuery = {},
  ): Promise<readonly CategoryTreeNode[]> {
    const nodes = await this.tree(kind === 'product' ? 'product-category' : 'device-category', query)
    return nodes as unknown as readonly CategoryTreeNode[]
  }

  // ---------------------------------------------------------------- 内部

  /** 一条 `in (…)` 或无条件读。 */
  private list<RowT>(
    model: string,
    properties: readonly string[],
    filters: readonly FieldFilter[],
    orders?: readonly QueryOrder[],
  ): Promise<readonly RowT[]> {
    return this.db.queries<RowT>(model, properties).list({
      filters,
      ...(orders === undefined ? {} : { orders }),
    })
  }

  /**
   * 分页（`CrudController.page` 的 12 格矩阵）。
   *
   * | `pageSize` | `pageNo` | 结果 |
   * | --- | --- | --- |
   * | `-1` / `0` / `2147483647` | 任意 | 全量、`total = 行数` |
   * | `-3` / `-2` | `>= 1` | 400（JVM `offset is too big`；TS 统一成 `分页范围非法`） |
   * | `-3` / `-2` | `<= 0` | `total = 0`、`list = []` |
   * | `>= 1` | `<= 0` | `total = 0`、`list = []` |
   *
   * `total` 是**字符串**（Kotlin `PageResult.total: Long`，19 位不丢精度）。
   * 排序恒 `id desc`（契约的 `defaultOrders`）。
   */
  private async page<RowT, View>(
    model: string,
    properties: readonly string[],
    filters: readonly FieldFilter[],
    pageNo: number,
    pageSize: number,
    map: (rows: readonly RowT[]) => Promise<readonly View[]> | readonly View[],
  ): Promise<AssetPage<View>> {
    if (NO_LIMIT.has(pageSize)) {
      const rows = await this.list<RowT>(model, properties, filters, ID_DESC)
      return { list: await map(rows), total: String(rows.length) }
    }
    if (pageNo < 1) return { list: [], total: '0' }
    if (pageSize < 0) throw platformError('validation', '分页范围非法')
    // `db.queries().page()` 走 `fetchCount()` + `fetchRange()`（不是 `fetchPage`：
    // 那个会把越界页号钳回最后一页，见 tgm-ext `query.ts` 文件头）。
    const result = await this.db.queries<RowT>(model, properties).page({ filters, orders: ID_DESC, pageNo, pageSize })
    return { list: await map(result.rows), total: String(result.totalRowCount) }
  }

  /**
   * 设备读侧条件：两个关联参数各要一次子查询，所以这条是**异步**的。
   *
   * `categoryId` 走 `device_category_mapping`、`productId` 走 `iot_device_product_link`
   * —— 两条都不是 `iot_device` 上的列（`product_id` 那一列在 PG 上全是 NULL）。
   * 子查询先取 id 列表、主查询再用 `oneOf`：一次取全，之后主查询仍是「一张表 + 若干
   * 等值/包含条件」，两种方言的 SQL 完全一致。
   *
   * 强转与文案复用 `legacyIdentifier`（`请求参数 id 格式错误`），因为契约里这两个
   * 属性的类型是 `Long` —— 见 `PRODUCT_QUERY_FIELDS` 的注释。
   */
  private async deviceFilters(
    conditions: AssetConditions,
    tenantId: string | null,
  ): Promise<readonly FieldFilter[]> {
    const filters: FieldFilter[] = [...parameterFilters(conditions, DEVICE_QUERY_FIELDS)]
    const categoryId = associationParameterOf(conditions, 'categoryId')
    if (categoryId !== undefined) {
      const ids = await this.linkedIds(MAPPING, 'deviceId', 'categoryId', [categoryId])
      filters.push({ kind: 'oneOf', property: 'id', value: ids })
    }
    const productId = associationParameterOf(conditions, 'productId')
    if (productId !== undefined) {
      const ids = await this.linkedIds(DEVICE_PRODUCT_LINK, 'deviceId', 'productId', [productId])
      filters.push({ kind: 'oneOf', property: 'id', value: ids })
    }
    filters.push(NOT_DELETED)
    if (tenantId !== null) filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
    return filters
  }

  /** 关联表里「目标方 in (…)」的源方 id 列表。 */
  private async linkedIds(
    model: string,
    sourceProperty: string,
    targetProperty: string,
    targets: readonly string[],
  ): Promise<readonly string[]> {
    const rows = await this.db.selects<Row>(model, [sourceProperty, targetProperty])
      .whereIn(targetProperty, targets)
    return rows.map((row) => String(row[sourceProperty]))
  }

  /** `base_node_relation` 的边（`graphId` 缺省 = 只认 `graph_id IS NULL`）。 */
  private relations(options: {
    readonly graphId?: string
    readonly graphVersion?: number
    readonly relation?: string
    readonly nodeIds: readonly string[]
  }): Promise<readonly Row[]> {
    if (options.nodeIds.length === 0) return Promise.resolve([])
    const filters: FieldFilter[] = [
      { kind: 'oneOf', property: 'fromNodeId', value: options.nodeIds },
      { kind: 'oneOf', property: 'toNodeId', value: options.nodeIds },
      options.graphId === undefined
        ? { kind: 'isNull', property: 'graphId' }
        : { kind: 'equals', property: 'graphId', value: options.graphId },
    ]
    if (options.graphVersion !== undefined) {
      filters.push({ kind: 'equals', property: 'graphVersion', value: options.graphVersion })
    }
    if (options.relation !== undefined) {
      filters.push({ kind: 'equals', property: 'relation', value: options.relation })
    }
    const orders: QueryOrder[] = [
      { property: 'graphVersion', direction: 'desc' },
      { property: 'id', direction: 'asc' },
    ]
    return this.list<Row>(RELATION, RELATION_PROPERTIES, filters, orders)
  }
}

// ------------------------------------------------------------------ 视图投影

/**
 * 产品一行 → 响应（`page` / `get` / `simple-list` / `list-by-condition` 共用）。
 *
 * 键序照 182 实测的 31 键最全样例（台账 R3.59 §4.1）。`allProtocols` 的判据是
 * 「默认协议存在」而不是「merge 后非空」—— 见文件头第 1 条。
 */
async function decorateProducts(
  db: Db,
  rows: readonly ProductRow[],
  tenantId: string | null = null,
): Promise<readonly ProductView[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => String(row.id))
  const categoryIds = distinctText(rows.map((row) => row.categoryId))
  const protocolIds = distinctText(rows.map((row) => row.protocolId))
  const [categories, defaultProtocols, thingModels, devices, protocols, thingModelLinks, protocolLinks] = await Promise.all([
    // 分类表没有 `deleted` / `tenant_id` 列，只能按 id 取。
    loadByIds<CategoryRow>(db, PRODUCT_CATEGORY, PRODUCT_CATEGORY_PROPERTIES, categoryIds),
    // 协议 / 物模型有 `deleted` 列但没有 `tenant_id`：只补 `deleted <> 1`。
    loadByIds<Row>(db, PROTOCOL, PROTOCOL_PROPERTIES, protocolIds, [NOT_DELETED]),
    loadByLinks(db, PRODUCT_THING_MODEL_LINK, 'productId', 'thingModelId', ids, THING_MODEL, THING_MODEL_PROPERTIES, [NOT_DELETED]),
    loadDevicesOfProducts(db, ids, tenantId),
    loadByLinks(db, PRODUCT_PROTOCOL_LINK, 'productId', 'protocolId', ids, PROTOCOL, PROTOCOL_PROPERTIES, [NOT_DELETED]),
    linkIdsOf(db, PRODUCT_THING_MODEL_LINK, 'productId', 'thingModelId', ids),
    linkIdsOf(db, PRODUCT_PROTOCOL_LINK, 'productId', 'protocolId', ids),
  ])
  const categoryById = new Map(categories.map((row) => [String(row.id), categoryViewOf(row)]))
  const protocolById = new Map(defaultProtocols.map((row) => [String(row.id), protocolViewOf(row)]))
  const thingModelById = new Map(thingModels.map((row) => [String(row.id), thingModelViewOf(row)]))
  const protocolViewById = new Map(protocols.map((row) => [String(row.id), protocolViewOf(row)]))

  return rows.map((row) => {
    const id = String(row.id)
    /**
     * `categoryId` / `protocolId` 是 Jimmer 的 `@IdView`：它取的是**关联对象**的 id，
     * 不是实体上的那一列。所以「列里有值、但目标行不存在」时必须回 `null` ——
     * 实测 `/iot/product/page` 里 4 行的 `category_id` 指向已物理删除的分类、
     * 十几行的 `protocol_id` 指向不存在的协议（`962000003001` / `962000003002` /
     * `999999` / `3001`），JVM 一律给 `null`，而这里早先照列直给，于是对不上。
     *
     * 映射到真实表：`category` 命中 → `category.id`，`protocol` 命中 → `protocol.id`。
     */
    const categoryKey = optionalText(row.categoryId)
    const protocolKey = optionalText(row.protocolId)
    const category = categoryKey === undefined ? undefined : categoryById.get(categoryKey)
    const protocol = protocolKey === undefined ? undefined : protocolById.get(protocolKey)
    const categoryId = category === undefined ? undefined : category.id
    const protocolId = protocol === undefined ? undefined : protocol.id

    const ownThingModels = (thingModelLinks.get(id) ?? [])
      .map((linkId) => thingModelById.get(linkId))
      .filter((view): view is ThingModelView => view !== undefined)
    const ownProtocols = (protocolLinks.get(id) ?? [])
      .map((linkId) => protocolViewById.get(linkId))
      .filter((view): view is ProtocolView => view !== undefined)
    const briefs = devices.get(id) ?? []

    return {
      id,
      ...optional('name', optionalText(row.name)),
      ...optional('namespace', optionalText(row.namespace)),
      ...optional('nodeType', optionalText(row.nodeType)),
      ...optional('createTime', dateTimeText(row.createTime)),
      ...optional('updateTime', dateTimeText(row.updateTime)),
      ...optional('description', optionalText(row.description)),
      ...optional('remark', optionalText(row.remark)),
      ...optional('tenantId', optionalText(row.tenantId)),
      ...optional('authType', optionalInt(row.authType)),
      ...optional('config', optionalText(row.config)),
      ...optional('dataFormat', optionalInt(row.dataFormat)),
      ...optional('icon', optionalText(row.icon)),
      ...optional('image', optionalText(row.image)),
      ...optional('manufacturer', optionalText(row.manufacturer)),
      ...optional('model', optionalText(row.model)),
      ...optional('netType', optionalInt(row.netType)),
      ...optional('productKey', optionalText(row.productKey)),
      ...optional('state', optionalInt(row.state)),
      ...optional('useScenarios', optionalText(row.useScenarios)),
      ...(protocol === undefined
        ? {}
        : { allProtocols: mergeProtocols([protocol], ownProtocols) }),
      deviceCount: briefs.length,
      ...(category === undefined ? {} : { category }),
      ...(protocol === undefined ? {} : { protocol }),
      thingModels: ownThingModels,
      devices: briefs,
      protocols: ownProtocols,
      categoryId: categoryId ?? null,
      protocolId: protocolId ?? null,
      thingModelIds: ownThingModels.map((view) => view.id),
      deviceIds: briefs.map((brief) => brief.id),
      protocolIds: ownProtocols.map((view) => view.id),
    } satisfies ProductView
  })
}

/**
 * 设备一行 → 响应（39 键最全样例，台账 R3.59 §4.2）。
 *
 * 四处与产品不同：
 *
 * 1. **`allProtocols` / `allThingModels` 恒出**（可为空数组）；
 * 2. **`categories`** 元素**没有 `sort`**（设备分类表没有那一列）；
 * 3. **`product` 对象是产品的「去关联版」**（没有 `categoryId` / `deviceCount` /
 *    `devices` / `allProtocols` / `category`）；
 * 4. **`latitude` / `longitude` 是数字**（PG `numeric` 交回字符串，要 `Number()`）。
 */
async function decorateDevices(
  db: Db,
  rows: readonly DeviceRow[],
  tenantId: string | null = null,
): Promise<readonly DeviceView[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => String(row.id))
  const areaIds = distinctText(rows.map((row) => row.areaId))
  const [mappings, areas, productLinks, things, protocols, thingModelLinks, protocolLinks] = await Promise.all([
    db.selects<Row>(MAPPING, ['deviceId', 'categoryId']).whereIn('deviceId', ids),
    // `system_area` 没有 `deleted` 列（表上只有 updater/creator），只按 id 取。
    loadByIds<Row>(db, AREA, AREA_PROPERTIES, areaIds, [], 'descriptor'),
    db.selects<Row>(DEVICE_PRODUCT_LINK, ['deviceId', 'productId']).whereIn('deviceId', ids),
    loadByLinks(db, DEVICE_THING_MODEL_LINK, 'deviceId', 'thingModelId', ids, THING_MODEL, THING_MODEL_PROPERTIES, [NOT_DELETED]),
    loadByLinks(db, DEVICE_PROTOCOL_LINK, 'deviceId', 'protocolId', ids, PROTOCOL, PROTOCOL_PROPERTIES, [NOT_DELETED]),
    linkIdsOf(db, DEVICE_THING_MODEL_LINK, 'deviceId', 'thingModelId', ids),
    linkIdsOf(db, DEVICE_PROTOCOL_LINK, 'deviceId', 'protocolId', ids),
  ])

  const categoryIds = distinctText(mappings.map((row) => row.categoryId))
  const categories = categoryIds.length === 0
    ? []
    : await loadByIds<CategoryRow>(db, DEVICE_CATEGORY, DEVICE_CATEGORY_PROPERTIES, categoryIds)
  const categoryById = new Map(categories.map((row) => [String(row.id), categoryViewOf(row)]))
  const categoriesOfDevice = new Map<string, CategoryView[]>()
  for (const mapping of mappings) {
    const category = categoryById.get(String(mapping.categoryId))
    if (category === undefined) continue
    const deviceId = String(mapping.deviceId)
    categoriesOfDevice.set(deviceId, [...(categoriesOfDevice.get(deviceId) ?? []), category])
  }

  const productIdOfDevice = new Map(productLinks.map((link) => [String(link.deviceId), String(link.productId)]))
  const productRows = await loadByIds<ProductRow>(
    db,
    PRODUCT,
    PRODUCT_PROPERTIES,
    distinctText(productLinks.map((link) => link.productId)),
    [NOT_DELETED],
  )
  // 嵌套的 `product` 对象是「产品的去关联版」：`devices` / `deviceCount` 不出，
  // 所以这里传 `null` 不会丢信息，也省掉一圈与当前设备无关的设备查询。
  const products = await decorateProducts(db, productRows)
  const productById = new Map(products.map((view) => [view.id, view]))

  const areaById = new Map(areas.map((row) => [String(row.id), areaViewOf(row)]))
  const thingModelById = new Map(things.map((row) => [String(row.id), thingModelViewOf(row)]))
  const protocolViewById = new Map(protocols.map((row) => [String(row.id), protocolViewOf(row)]))

  return rows.map((row) => {
    const id = String(row.id)
    const areaId = optionalText(row.areaId)
    const productId = productIdOfDevice.get(id)
    const product = productId === undefined ? undefined : productById.get(productId)
    const ownThingModels = (thingModelLinks.get(id) ?? [])
      .map((linkId) => thingModelById.get(linkId))
      .filter((view): view is ThingModelView => view !== undefined)
    const ownProtocols = (protocolLinks.get(id) ?? [])
      .map((linkId) => protocolViewById.get(linkId))
      .filter((view): view is ProtocolView => view !== undefined)
    const categoriesOfThis = categoriesOfDevice.get(id) ?? []
    const area = areaId === undefined ? undefined : areaById.get(areaId)
    const config = normalizeDeviceConfig(row.config)
    const displayConfig = normalizeDisplayConfig(row.displayConfig)
    return {
      id,
      ...optional('name', optionalText(row.name)),
      ...optional('namespace', optionalText(row.namespace)),
      ...optional('nodeType', optionalText(row.nodeType)),
      ...optional('createTime', dateTimeText(row.createTime)),
      ...optional('updateTime', dateTimeText(row.updateTime)),
      ...optional('status', optionalInt(row.status)),
      ...optional('tenantId', optionalText(row.tenantId)),
      ...optional('activeTime', dateTimeText(row.activeTime)),
      ...optional('address', optionalText(row.address)),
      ...optional('deviceKey', optionalText(row.deviceKey)),
      ...optional('deviceStatus', optionalText(row.deviceStatus)),
      ...optional('image', optionalText(row.image)),
      ...optional('industryType', optionalText(row.industryType)),
      ...optional('installDate', legacyDateText(row.installDate)),
      ...optional('keepaliveTime', optionalInt(row.keepaliveTime)),
      ...optional('latitude', numberOf(row.latitude)),
      ...optional('longitude', numberOf(row.longitude)),
      ...optional('offlineTime', dateTimeText(row.offlineTime)),
      ...optional('onlineTime', dateTimeText(row.onlineTime)),
      ...optional('ratedCurrent', doubleOf(row.ratedCurrent)),
      ...optional('rulePlanId', optionalText(row.rulePlanId)),
      ...optional('serialNumber', optionalText(row.serialNumber)),
      ...optional('topologyLimitCurrent', doubleOf(row.topologyLimitCurrent)),
      ...optional('videoUrl', optionalText(row.videoUrl)),
      ...(config === undefined ? {} : { config }),
      ...(displayConfig === undefined ? {} : { displayConfig }),
      allProtocols: mergeProtocols(
        product === undefined
          ? []
          : [product.protocol, ...(product.protocols ?? [])].filter(
            (item): item is ProtocolView => item !== undefined,
          ),
        ownProtocols,
      ),
      allThingModels: mergeThingModels(product?.thingModels ?? [], ownThingModels),
      categories: categoriesOfThis,
      ...(product === undefined ? {} : { product: deviceProductViewOf(product) }),
      ...(area === undefined ? {} : { area }),
      thingModels: ownThingModels,
      protocols: ownProtocols,
      categoryIds: categoriesOfThis.map((category) => category.id),
      productId: productId ?? null,
      areaId: areaId ?? null,
      thingModelIds: ownThingModels.map((view) => view.id),
      protocolIds: ownProtocols.map((view) => view.id),
    } satisfies DeviceView
  })
}

/** 协议整对象（13 键，后半段「有值才出」）。 */
function protocolViewOf(row: Row): ProtocolView {
  return {
    id: String(row.id),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('name', optionalText(row.name)),
    ...optional('protocolKey', optionalText(row.protocolKey)),
    ...optional('protocolType', optionalInt(row.protocolType)),
    ...optional('builtin', boolOf(row.builtin)),
    ...optional('protocolCategory', optionalText(row.protocolCategory)),
    ...optional('boundedContext', optionalText(row.boundedContext)),
    ...optional('communicationModel', optionalText(row.communicationModel)),
    ...optional('pointTerm', optionalText(row.pointTerm)),
    ...optional('addressTerm', optionalText(row.addressTerm)),
    ...optional('description', optionalText(row.description)),
  }
}

/**
 * 物模型视图。
 *
 * 四个 `*Spec` 的判据见 `asset-model.ts` 的 `ThingModelView` 注释。要点是
 * **`protocolSpec` 的两个子键恒在**（缺 = `null`），而 `eventSpec` / `propertySpec`
 * 恒 `{}`、`serviceSpec` 只留 `value`。`null` 列 → 键缺席。
 */
function thingModelViewOf(row: Row): ThingModelView {
  const protocolSpec = normalizeThingModelProtocolSpec(row.protocolSpec)
  const serviceSpec = normalizeThingModelServiceSpec(row.serviceSpec)
  return {
    id: String(row.id),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('accessMode', optionalText(row.accessMode)),
    ...optional('dataType', optionalText(row.dataType)),
    ...optional('description', optionalText(row.description)),
    ...optional('identifier', optionalText(row.identifier)),
    ...optional('name', optionalText(row.name)),
    ...optional('type', optionalText(row.type)),
    ...optional('unit', optionalText(row.unit)),
    ...(protocolSpec === undefined ? {} : { protocolSpec }),
    ...(isBlankJson(row.eventSpec) ? {} : { eventSpec: {} }),
    ...(serviceSpec === undefined ? {} : { serviceSpec }),
    ...(isBlankJson(row.propertySpec) ? {} : { propertySpec: {} }),
  }
}

/** `system_area` 的 5 键（`id` 是 `integer`，响应里是字符串）。 */
function areaViewOf(row: Row): AreaView {
  return {
    id: String(row.id),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('name', optionalText(row.name)),
    ...optional('type', optionalInt(row.type)),
  }
}

/** 分类行（产品分类多一个 `sort`；设备分类那一列不存在，键自然缺席）。 */
function categoryViewOf(row: CategoryRow): CategoryView {
  return {
    id: String(row.id),
    ...optional('name', optionalText(row.name)),
    ...optional('namespace', optionalText(row.namespace)),
    ...optional('nodeType', optionalText(row.nodeType)),
    ...optional('sort', optionalInt(row.sort)),
  }
}

/** `base_node_relation` → 一条边视图（`id` 是**关系行自己的** id）。 */
function relationViewOf(row: Row): GraphRelationView {
  return {
    id: String(row.id),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
    graphVersion: intOf(row.graphVersion) ?? 1,
    fromNodeId: String(row.fromNodeId),
    toNodeId: String(row.toNodeId),
    ...optional('relation', optionalText(row.relation)),
  }
}

/**
 * 图节点：实体整行（`有值才出`）+ 恒出的派生键。
 *
 * | kind | 恒出的键 |
 * | --- | --- |
 * | 产品 | `updaterId` / `creatorId` / `categoryId` / `protocolId` |
 * | 设备 | `updaterId` / `creatorId` / `areaId` |
 * | 分类 | 无（节点就 4~5 键） |
 *
 * 「恒出可 null」与「有值才出」的分界是实测的：`zzP5` 的 `creatorId` 是 `null` 但键在，
 * 而它的 `creator` 键不在。类型上两者都写 `?: T | null`（TS 无法表达这个差别），
 * 判据只在这一个函数里。
 *
 * 关联对象在图里退化成 **id 字符串**（`page` / `get` 里同名字段是完整对象）——
 * 同一份实体两种形状，这是最容易写错的一处。
 */
/**
 * graph 节点的**键序**（每组一张表，实测得出）。
 *
 * ## 为什么要有这张表
 *
 * `graphNodeOf()` 原来按 `Object.entries(row)` 的顺序出键，也就是**投影里的列序**。
 * 而 JVM 那边交的是 Jimmer 的 DTO —— 键序由**实体声明序**（含 `MappedSuperclass`
 * 展开）决定，与列序是两件事。实测两张表的差别：
 *
 * ```
 * GET /iot/product/graph
 *   JVM → id,name,nodeType,createTime,updateTime,updater,creator,deleted,tenantId,…
 *   TS  → id,name,nodeType,createTime,updateTime,tenantId,updater,creator,deleted,…   ← tenantId 提前
 * GET /iot/device/graph
 *   JVM → …,updateTime,updater,creator,deleted,status,tenantId,…
 *   TS  → …,updateTime,status,tenantId,updater,creator,…                              ← status 提前
 * ```
 *
 * 单看一条响应看不出来（值都对）；可它对**逐字节比对**、对 `Object.keys()` 驱动的
 * 表格列序、对前端「按第一个键判断节点类型」那类代码都是可见的。
 *
 * ## 表是怎么来的
 *
 * 把四组各 100+ 个节点的键序并起来求**拓扑约束**（每个节点的键序都是它的子序列），
 * 得到的唯一全序就是下面这四行。它与 Kotlin 的声明序逐字对应：
 *
 * | 来源 | 段 |
 * | --- | --- |
 * | `BaseNode` → `BaseSnowflakeId` / `BaseNamed` / `BaseNamespace` | `id` / `name` / `namespace` / `nodeType` |
 * | `BaseCreateTime` / `BaseUpdateTime` | `createTime` / `updateTime` |
 * | `BaseAudit` | `updater` / `creator` |
 * | `BaseDeleted` | `deleted` |
 * | 实体自己声明的列 | `authType` … `protocol` / `status` … `area` |
 * | 末尾那一组 | `updaterId` / `creatorId` / `categoryId` / `protocolId`（或 `areaId`）|
 *
 * 末组是**关联投影**：Jimmer 把 `@ManyToOne` 的 id 视图与两个审计人的 id 视图
 * 排在所有标量列之后。所以 `updaterId` 出现在 `updater` 之后，两处都得有。
 *
 * 写入这张表时**只写实测存在的键**，不要顺手补上「语义上该有」的键：JVM 的
 * `null` 标量列是**缺席**（不是 `null`），补进来会凭空多一个键。
 */
const GRAPH_KEY_ORDER: Readonly<Record<AssetKindName, readonly string[]>> = {
  product: [
    'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
    'updater', 'creator', 'deleted', 'description', 'remark', 'tenantId',
    'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model',
    'netType', 'productKey', 'state', 'useScenarios',
    'category', 'protocol',
    'updaterId', 'creatorId', 'categoryId', 'protocolId',
  ],
  device: [
    'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
    'updater', 'creator', 'deleted', 'status', 'tenantId',
    'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType',
    'installDate', 'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime',
    'ratedCurrent', 'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl',
    'config', 'displayConfig', 'area',
    'updaterId', 'creatorId', 'areaId',
  ],
  'product-category': ['id', 'name', 'namespace', 'nodeType', 'sort'],
  'device-category': ['id', 'name', 'namespace', 'nodeType'],
}

/**
 * graph 节点的一行 → 响应。
 *
 * **不能直接照搬 `list()` 交回的原始值**：那一步只做了「`bigint` → 字符串」。
 * 实测 182 上节点键序与类型与 `page` 那侧一致 —— 时分秒用 `"YYYY-MM-DD HH:mm:ss"`、
 * `numeric` / `double` 是数字、JSON 列探过再出、空串照出 —— 所以这里按列类型
 * 归一，规则与 `productViewOf` / `deviceViewOf` 用的是同一批工具函数。
 *
 * ## 逐列的判据从哪来
 *
 * | 列 | 归一 | 理由 |
 * | --- | --- | --- |
 * | `createTime` / `updateTime` / `activeTime` / `onlineTime` / `offlineTime` | {@link dateTimeText} | PG 交回 `Date`（`timestamptz`）或字符串（`varchar`），JVM 恒为定长文本 |
 * | `installDate` | {@link legacyDateText} | `date` 列 → `"YYYY-MM-DD"` |
 * | `latitude` / `longitude` / `ratedCurrent` / `topologyLimitCurrent` | {@link numberOf} | PG `numeric` / `double` 交回字符串或数字，JVM 是 JSON 数字 |
 * | `config` / `displayConfig` | `normalizeDeviceConfig` / `normalizeDisplayConfig` | 未知键要不要留、子对象键序，见那两个函数 |
 * | `keepaliveTime` / `status` / `authType` / `dataFormat` / `netType` / `state` / `sort` / `deleted` / `type` | {@link optionalInt} | `int` 列 |
 * | `id` / `tenantId` / 各类 `*Id` | 字符串 | `bigint`（雪花号，19 位不丢精度） |
 *
 * `deleted` 是**唯一一个「值为 0 也要出」**的整型列（其它整型列 `0` 也出，这里特别
 * 提是因为它容易被当成「已删除就不要」而误删键）。
 */
export function graphNodeOf(row: Row, kind: AssetKindName): Readonly<Record<string, unknown>> {
  const isCategory = kind === 'product-category' || kind === 'device-category'
  // 关联 id 视图（`category` / `protocol` / `area`）由 `updater` / `creator` 两列派生，
  // 在投影里没有自己的列 —— 先算出来，再按 {@link GRAPH_KEY_ORDER} 的顺序装配。
  const categoryId = optionalText(row.categoryId)
  const protocolId = optionalText(row.protocolId)
  const areaId = optionalText(row.areaId)
  /** 键 → 值；`undefined` 表示这个键不该出现（JVM 的 `null` 标量列是缺席）。 */
  const values = new Map<string, unknown>()
  for (const [key, value] of Object.entries(row)) {
    // 设备分类表没有 `sort` 列，但 `list()` 的投影里也没有它 —— 不用刻意跳过；
    // 这一句只为「万一投影变了」兜住形状。
    if (key === 'sort' && kind === 'device-category') continue
    const normalized = graphScalarOf(key, value, kind)
    if (normalized === undefined) continue
    values.set(key, normalized)
  }
  if (!isCategory) {
    if (categoryId !== undefined) values.set('category', categoryId)
    if (protocolId !== undefined) values.set('protocol', protocolId)
    if (areaId !== undefined) values.set('area', areaId)
    // 审计与关联 id 视图**恒出键**（JVM `@ManyToOne` 的 id view 序列化成 `null` 也不缺席）。
    values.set('updaterId', optionalText(row.updater) ?? null)
    values.set('creatorId', optionalText(row.creator) ?? null)
    if (kind === 'product') {
      values.set('categoryId', categoryId ?? null)
      values.set('protocolId', protocolId ?? null)
    } else {
      values.set('areaId', areaId ?? null)
    }
  }
  // 按契约键序装配。不在表里的键（投影改了而表没跟上）**追加在末尾**而不是丢掉：
  // 丢掉一个键是静默缺陷，多一个键至少能被对拍看见。表本身有 `backend/tests` 钉住。
  const node: Record<string, unknown> = {}
  for (const key of GRAPH_KEY_ORDER[kind]) {
    if (!values.has(key)) continue
    node[key] = values.get(key)
    values.delete(key)
  }
  for (const [key, value] of values) node[key] = value
  return node
}

/**
 * graph 节点里一列的归一；`undefined` 表示「这个键不该出现」。
 *
 * `kind` 参与判断，因为**同名列在两张表里是不同类型**：
 *
 * | 列 | `iot_product` | `iot_device` |
 * | --- | --- | --- |
 * | `config` | `text`（可能根本不是 JSON：`cfg` / `c` / `{"x":1}` / `{}`） | `jsonb`（DTO 形状） |
 * | `displayConfig` | 没有这一列 | `jsonb` |
 *
 * 产品侧照**原文**透传（实测 `{"a":1}` 原样出、`cfg` 也原样出，都不补默认键），
 * 设备侧才走 `normalizeDeviceConfig()` / `normalizeDisplayConfig()`。
 * 把两者合成一条「都归一」会让产品的 `config: "cfg"` 变成键缺席 —— 少一个键不报错。
 */
function graphScalarOf(key: string, value: unknown, kind: AssetKindName): unknown {
  if (value === null || value === undefined) return undefined
  switch (key) {
    case 'createTime':
    case 'updateTime':
    case 'activeTime':
    case 'onlineTime':
    case 'offlineTime':
      return dateTimeText(value)
    case 'installDate':
      return legacyDateText(value)
    // 同样分两档：`latitude` / `longitude` 是 `numeric`（`BigDecimal`），
    // `ratedCurrent` / `topologyLimitCurrent` 是 `double precision`（`Double`）。
    // 合成一条会让 `Infinity` 在 graph / tree 上照样消失（见 `doubleOf` 的注释）。
    case 'latitude':
    case 'longitude':
      return numberOf(value)
    case 'ratedCurrent':
    case 'topologyLimitCurrent':
      return doubleOf(value)
    case 'config':
      // 见上面那张表：产品是 `text` 原文透传，设备是 `jsonb` 走 DTO 归一。
      return kind === 'product' ? value : normalizeDeviceConfig(value)
    case 'displayConfig':
      return normalizeDisplayConfig(value)
    case 'keepaliveTime':
    case 'status':
    case 'authType':
    case 'dataFormat':
    case 'netType':
    case 'state':
    case 'sort':
    case 'deleted':
    case 'type':
      return optionalInt(value)
    default:
      return typeof value === 'bigint' ? String(value) : value
  }
}

// ------------------------------------------------------------------ 归一

/**
 * `config` 归一（`IotDeviceConfig` DTO）。
 *
 * 只留 `modbus` / `s7`，未知键丢；两个子对象**键恒在**（缺席 = `null`），数值一律转
 * **字符串**（`502` → `"502"`）。`null` / 无法解析 → `undefined`（键缺席）。
 */
export function normalizeDeviceConfig(value: unknown): DeviceConfigView | undefined {
  const parsed = jsonObjectOf(value)
  if (parsed === undefined) return undefined
  const modbus = jsonObjectOf(parsed.modbus)
  const s7 = jsonObjectOf(parsed.s7)
  return {
    modbus: modbus === undefined
      ? null
      : {
        host: jsonTextOf(modbus.host),
        port: scalarText(modbus.port),
        unitId: scalarText(modbus.unitId),
        baseAddress: scalarText(modbus.baseAddress),
      },
    s7: s7 === undefined
      ? null
      : {
        ip: jsonTextOf(s7.ip),
        port: scalarText(s7.port),
        plcType: jsonTextOf(s7.plcType),
      },
  }
}

/**
 * `displayConfig` 归一（`IotDeviceDisplayConfig` DTO）。
 *
 * 与 `config` 的两处差别都是实测的：
 *
 * 1. **未知顶层键保留**（`{"aaa": 5}` 原样带出），且排在两个已知键**之后**；
 * 2. 子对象里的数值是**数字**，不是字符串（`"port": "502"` 在 `config` 里保持字符串，
 *    而这里的 `x` / `width` 是 `number`）。
 *
 * ## ⚠️ 这里曾经写着一个做不到的承诺
 *
 * 这一段的原文是「子对象里的数值是 **float**（`1` → `1.0`），不是字符串」——
 * 而实现用的是 `numberOf()`，返回 JS `number`，序列化出来就是 `1`，不是 `1.0`。
 * 注释声明了一件代码没做的事（与 `migration-ledger.md` 第 36 轮教训 15 同形：
 * **写下的理由要比结论更经得起查**）。
 *
 * 真库对拍（`wt_asset_cmp_jvm` vs TS）里这一位确实是分叉：
 *
 * ```
 * JVM  {"twoDimensional":{"x":1.0,"y":null,"height":null,"width":3.0}}
 * TS   {"twoDimensional":{"x":1,  "y":null,"height":null,"width":3  }}
 * ```
 *
 * 但**没有在这里修**，理由是修法比缺陷大：JS 的 `number` 只有一种形状，要在
 * `JSON.stringify()` 里输出 `1.0` 得自定义 `toJSON` 或改用字符串 —— 前者把问题挪到
 * 序列化层（同一份对象在别处 `stringify` 时行为不同），后者改掉类型（前端读这一位
 * 是当数字用的）。而 `1` 与 `1.0` 在**值**上相等，前端拖动、缩放都用得上。
 *
 * 所以现状是「记下来、不修」：这一位只在逐字对拍时有差异，不影响任何调用方。
 * 真正的判据是**这条注释不能再声称它做到了** —— 注释现在是准的。
 *
 * `twoDimensional` 的键序是 `x, y, height, width`（`height` 在 `width` 前 ——
 * 照 DTO 的字段声明序，不是字典序）。
 *
 * ## tagged 形状（`{"type":"2d"}` / `{"type":"3d"}`）
 *
 * 新写入的行在入库前已经由 `displayConfigShapeOf()` 展开，但库里可能还有历史行或
 * 外部直接写进来的 tagged 文本。JVM 读回时同样走反序列化器，把 tagged 形状当成
 * 对应的复合对象，所以这里也调同一个函数。
 *
 * 与写侧的唯一差别是**校验失败的处理**：读到坏形状（例如 `{"type":"4d"}`）时 JVM
 * 在反序列化阶段抛错、整个请求 500。`grm-asset-read` 的既有纪律是「坏数据不炸读」
 * （`normalizeDeviceConfig` 同样宽松），所以这里吞掉异常并退回 `undefined`。
 * 写侧仍然严格 400，不会让新的坏数据再进来。
 *
 * 非有限数（`"NaN"` / `"Infinity"` / `"-Infinity"`）：写侧把它们存成同形字符串，
 * `numberOf()` 对这几个字符串会给 `undefined`，于是键变成 `null`，与 JVM 的
 * `Double.NaN` 经 `jsonb` 读回成字符串的**值**不一致。这里先按字符串认回，
 * 让读回形状与 JVM 的 `{"x":"NaN"}` 一致（`:48099` 实测）。
 */
export function normalizeDisplayConfig(value: unknown): DisplayConfigView | undefined {
  const parsed = jsonObjectOf(value)
  if (parsed === undefined) return undefined
  let shape: DisplayConfigShape
  try {
    shape = displayConfigShapeOf(parsed)
  } catch {
    // 坏 tagged 值只影响这一列：JVM 在这里 500，但读侧已有行不应让整个 `get` 失败。
    return undefined
  }
  const two = shape.twoDimensional
  const three = shape.threeDimensional
  const extra: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(shape)) {
    if (key === 'twoDimensional' || key === 'threeDimensional') continue
    extra[key] = item
  }
  return {
    twoDimensional: two === null
      ? null
      : {
        x: displayCoordinateOf(two.x),
        y: displayCoordinateOf(two.y),
        height: displayCoordinateOf(two.height),
        width: displayCoordinateOf(two.width),
      },
    threeDimensional: three === null
      ? null
      : {
        x: displayCoordinateOf(three.x),
        y: displayCoordinateOf(three.y),
        z: displayCoordinateOf(three.z),
        angle: displayCoordinateOf(three.angle),
        moduleName: jsonTextOf(three.moduleName),
      },
    ...extra,
  }
}

/**
 * 一个展示坐标：有限数 → `number`，`"NaN"` / `"Infinity"` / `"-Infinity"` 原样字符串，
 * 其余（`null` / 非数字 / 空串）→ `null`。
 *
 * 这三个字符串来自写侧的 `javaDoubleOfString()`：JVM 的 `Double` 经 `jsonb` 往返后
 * 就是字符串，TS 若不认回来会把它们读成 `null`（值丢失）。
 */
function displayCoordinateOf(value: unknown): DeviceDisplayCoordinate {
  const text = jsonTokenText(value)
  const candidate = text ?? value
  if (candidate === 'NaN' || candidate === 'Infinity' || candidate === '-Infinity') return candidate
  return numberOf(candidate) ?? null
}

/** `protocolSpec`：`modbus` / `s7` 两键恒在，未知键丢。`null` → `undefined`（键缺席）。 */
function normalizeThingModelProtocolSpec(value: unknown): ThingModelProtocolSpec | undefined {
  const parsed = jsonObjectOf(value)
  if (parsed === undefined) return undefined
  const modbus = jsonObjectOf(parsed.modbus)
  const s7 = jsonObjectOf(parsed.s7)
  return {
    modbus: modbus === undefined ? null : { offset: jsonIntOf(modbus.offset) ?? null },
    s7: s7 === undefined
      ? null
      : {
        area: jsonTextOf(s7.area),
        areaNumber: jsonIntOf(s7.areaNumber) ?? null,
        byteOffset: jsonIntOf(s7.byteOffset) ?? null,
        bitOffset: jsonIntOf(s7.bitOffset) ?? null,
      },
  }
}

/**
 * `serviceSpec`：DTO 只有一个 `value` 字段，其余丢掉（实测库里 `{"a":1}` → `{"value":null}`）。
 *
 * `eventSpec` / `propertySpec` 的 DTO 一个可序列化字段都没有，所以恒 `{}` ——
 * 见 `thingModelViewOf()`。
 */
function normalizeThingModelServiceSpec(value: unknown): { readonly value: unknown } | undefined {
  const parsed = jsonObjectOf(value)
  if (parsed === undefined) return undefined
  return { value: parsed.value ?? null }
}

// ------------------------------------------------------------------ 合并

/**
 * 协议合并（Kotlin `ThingModelMerge.mergeProtocols`）。
 *
 * 按 `id` 去重、保首次出现的位置。产品用 `merge([默认协议], 边协议)`，
 * 设备用 `merge([产品默认协议], 产品边协议, 设备协议)`。
 */
export function mergeProtocols(...groups: readonly (readonly ProtocolView[])[]): readonly ProtocolView[] {
  const seen = new Set<string>()
  const merged: ProtocolView[] = []
  for (const group of groups) {
    for (const item of group) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

/**
 * 物模型合并：键 `(type, identifier)`，**后者覆盖前者**（设备覆盖产品）。
 *
 * 位置保**首次出现**：产品那批先排，设备里同键的只替换内容不换位置，设备独有的键
 * 追加在后面。实测 `dv358bFull`：产品的 `Voltage` 被设备同名物模型替换。
 */
export function mergeThingModels(
  base: readonly ThingModelView[],
  overrides: readonly ThingModelView[],
): readonly ThingModelView[] {
  const position = new Map<string, number>()
  const merged: ThingModelView[] = []
  for (const item of [...base, ...overrides]) {
    const key = `${item.type ?? ''}\u0000${item.identifier ?? ''}`
    const existing = position.get(key)
    if (existing === undefined) {
      position.set(key, merged.length)
      merged.push(item)
      continue
    }
    merged[existing] = item
  }
  return merged
}

/**
 * 设备的 `product` 对象 = 产品行**去掉**五个键
 * （`categoryId` / `deviceCount` / `devices` / `allProtocols` / `category`）。
 *
 * 不复用「`ProductView` 再删键」：那会留下一个「看起来像产品行、少五列」的类型，
 * 而 `DeviceProductView` 是契约里独立的一段（键序也不同：`protocol` 之后直接是
 * `thingModels`，没有 `deviceCount`）。
 */
function deviceProductViewOf(product: ProductView): DeviceProductView {
  return {
    id: product.id,
    ...optional('name', product.name),
    ...optional('namespace', product.namespace),
    ...optional('nodeType', product.nodeType),
    ...optional('createTime', product.createTime),
    ...optional('updateTime', product.updateTime),
    ...optional('description', product.description),
    ...optional('remark', product.remark),
    ...optional('tenantId', product.tenantId),
    ...optional('authType', product.authType),
    ...optional('config', product.config),
    ...optional('dataFormat', product.dataFormat),
    ...optional('icon', product.icon),
    ...optional('image', product.image),
    ...optional('manufacturer', product.manufacturer),
    ...optional('model', product.model),
    ...optional('netType', product.netType),
    ...optional('productKey', product.productKey),
    ...optional('state', product.state),
    ...optional('useScenarios', product.useScenarios),
    ...(product.protocol === undefined ? {} : { protocol: product.protocol }),
    thingModels: product.thingModels ?? [],
    protocols: product.protocols ?? [],
    protocolId: product.protocolId ?? null,
    thingModelIds: product.thingModelIds ?? [],
    protocolIds: product.protocolIds ?? [],
  }
}

// ------------------------------------------------------------------ 表元数据

/** 四组端点的名字（产品/设备/两个分类）。 */
export type AssetKindName = 'product' | 'device' | 'product-category' | 'device-category'

/** 两张分类表 + 各自的投影列。 */
function categoryTableOf(kind: 'product' | 'device'): readonly [string, readonly string[]] {
  return kind === 'product'
    ? [PRODUCT_CATEGORY, PRODUCT_CATEGORY_PROPERTIES]
    : [DEVICE_CATEGORY, DEVICE_CATEGORY_PROPERTIES]
}

/** 图/树四组元数据：模型名、投影列、是否带租户与删除过滤。 */
function graphTableOf(kind: AssetKindName): {
  readonly model: string
  readonly properties: readonly string[]
  readonly scoped: boolean
} {
  switch (kind) {
    case 'product':
      return { model: PRODUCT, properties: PRODUCT_PROPERTIES, scoped: true }
    case 'device':
      return { model: DEVICE, properties: DEVICE_PROPERTIES, scoped: true }
    case 'product-category':
      return { model: PRODUCT_CATEGORY, properties: PRODUCT_CATEGORY_PROPERTIES, scoped: false }
    case 'device-category':
      return { model: DEVICE_CATEGORY, properties: DEVICE_CATEGORY_PROPERTIES, scoped: false }
  }
}

/**
 * 节点顺序：**只有产品分类**是 `sort asc, id asc`，其余三组都是 `id asc`。
 *
 * 这个函数早先把 `product` 也算进 `sort` 那一支 —— 而 `iot_product` **没有
 * `sort` 列**（`PRODUCT_PROPERTIES` 里也没有）。`queries().list()` 会对未知属性
 * 拼出一个空排序项，于是 `@ts-grm/sql` 在渲染 `ORDER BY` 时抛
 * `undefined is not an object (evaluating 'order.expression.accept')`，
 * `GET /iot/product/graph` 与 `/iot/product/tree` 直接 500。
 *
 * 182 实测四组的节点序：
 *
 * | 组 | 顺序 | 证据 |
 * | --- | --- | --- |
 * | 产品 | `id asc` | 148 个节点全序递增（`123456789` 起） |
 * | 设备 | `id asc` | 106 个节点全序递增（`999000000777` 起） |
 * | 产品分类 | `sort asc, id asc` | 首 8 个 `sort` = 1,2,2,3,4,5,5,6 |
 * | 设备分类 | `id asc` | 20 个节点全序递增（`1`、`2`、…） |
 */
function nodeOrdersOf(kind: AssetKindName): readonly QueryOrder[] {
  return kind === 'product-category'
    ? [{ property: 'sort', direction: 'asc' }, { property: 'id', direction: 'asc' }]
    : ID_ASC
}

/**
 * 关系的版本收敛：`graphVersion` 显式给了就用它，否则取边里的**最大值**，
 * 一条边都没有时回 `DEFAULT_GRAPH_VERSION`（= 1）。
 */
function resolveGraphVersion(relations: readonly Row[], requested: number | undefined): number {
  if (requested !== undefined) return requested
  let max = 0
  for (const row of relations) {
    const version = intOf(row.graphVersion) ?? 1
    if (version > max) max = version
  }
  return max === 0 ? 1 : max
}

// ------------------------------------------------------------------ 取数工具

/**
 * 按 id 批量取行（`in (…)`；空集合不发语句）。
 *
 * `via` 决定走哪条端口，两者**不能混**：
 *
 * | | `queries()` | `selects()` |
 * | --- | --- | --- |
 * | 认什么 | `entities.ts` 里 `defineEntity()` 的**静态模型** | `registerDescriptors()` 登记的**描述符** |
 * | 典型 | `IotProduct` / `IotDevice` / `IotProtocol` | `IotAreaView` / `*Link` / `*LinkView` |
 *
 * 传错不会「差不多能跑」：`queries('IotAreaView')` 当场抛
 * `没有名为 "IotAreaView" 的模型`，但只在 `ids` 非空时才抛 —— 于是
 * 「`device.area_id` 全是 NULL 的探针库」上一路绿，真库上一有设备填了地区就整页 500。
 */
async function loadByIds<RowT>(
  db: Db,
  model: string,
  properties: readonly string[],
  ids: readonly string[],
  extra: readonly FieldFilter[] = [],
  via: 'model' | 'descriptor' = 'model',
): Promise<readonly RowT[]> {
  if (ids.length === 0) return []
  if (via === 'descriptor') {
    // 描述符端口只收一个等值 / `in` 条件，没有 `filters` 数组；`extra` 的两种
    // 用法（`deleted` / 租户）在描述符表上都不需要 —— 那些表没有这两列。
    return db.selects<RowT>(model, properties).whereIn('id', ids)
  }
  return db.queries<RowT>(model, properties).list({
    filters: [{ kind: 'oneOf', property: 'id', value: ids }, ...extra],
  })
}

/**
 * 「作为关联对象被读出来」的设备行的判据：`deleted <> 1` + 租户。
 *
 * 产品 `page` 的 `devices[]` / `deviceCount` 走这条。**它不是「不过滤」** ——
 * 文件头第 2 条早先写的是「JVM 的 `@Formula` 不带删除过滤」，182 上逐值实测推翻了
 * 那个结论（见台账 R3.61 §2）：
 *
 * | 设备的 `deleted` | 产品 `deviceCount` |
 * | --- | --- |
 * | `0` / `2` / `3` / `9` | 计入 |
 * | `1` | **不计入** |
 * | `tenant_id` 与请求租户不同 / 为 `NULL` | **不计入** |
 *
 * 租户这一条最容易漏：`r368S7P` 名下 5 台设备 `tenant_id` 全是 `NULL`，JVM 说
 * `deviceCount: 0`，而对拍工具第一轮就是从这里分出叉的。
 */
function deviceAssociationFilters(tenantId: string | null): readonly FieldFilter[] {
  return tenantId === null ? [NOT_DELETED] : [NOT_DELETED, { kind: 'equals', property: 'tenantId', value: String(tenantId) }]
}

/**
 * 关联表 → 目标表：一次 `in (…)` 取关联行，再一次 `in (…)` 取目标行。
 *
 * 返回的目标行顺序是**目标表的返回序**（`in (…)` 不带 `order by`）。实测产品的
 * `thingModels` / `protocols` 就是这个顺序 —— 关联表的插入序不参与。
 */
async function loadByLinks(
  db: Db,
  linkModel: string,
  sourceProperty: string,
  targetProperty: string,
  sources: readonly string[],
  targetModel: string,
  targetProperties: readonly string[],
  targetFilters: readonly FieldFilter[] = [],
): Promise<readonly Row[]> {
  if (sources.length === 0) return []
  const links = await db.selects<Row>(linkModel, [sourceProperty, targetProperty])
    .whereIn(sourceProperty, sources)
  return loadByIds<Row>(
    db,
    targetModel,
    targetProperties,
    distinctText(links.map((link) => link[targetProperty])),
    targetFilters,
  )
}

/** 关联表：源 id → 目标 id 列表（顺序按关联表返回序）。 */
async function linkIdsOf(
  db: Db,
  linkModel: string,
  sourceProperty: string,
  targetProperty: string,
  sources: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const result = new Map<string, string[]>()
  if (sources.length === 0) return result
  const links = await db.selects<Row>(linkModel, [sourceProperty, targetProperty])
    .whereIn(sourceProperty, sources)
  for (const link of links) {
    const source = String(link[sourceProperty])
    const list = result.get(source) ?? []
    list.push(String(link[targetProperty]))
    result.set(source, list)
  }
  return result
}

/**
 * 产品的 `devices[]`（`@OneToMany mappedBy = "product"`）。
 *
 * 走视图 `iot_device_product_link`（`product_id` 是目标方）。**不过滤 `deleted`** ——
 * 见文件头第 2 条。元素是「设备读侧的有值才出标量」+ 归一后的 `config` /
 * `displayConfig`，**不含**任何关联。
 */
async function loadDevicesOfProducts(
  db: Db,
  productIds: readonly string[],
  tenantId: string | null = null,
): Promise<ReadonlyMap<string, readonly DeviceBriefView[]>> {
  const result = new Map<string, DeviceBriefView[]>()
  if (productIds.length === 0) return result
  /**
   * 两次查询，顺序取**第二次**（设备表）的：
   *
   * 1. 先在关联视图上按目标方 `product_id in (…)` 取边 —— 这一步只负责「哪些设备
   *    属于这个产品」；
   * 2. 再用这批 `device_id in (…)` 读设备表 —— `deviceIds` / `devices` 的元素顺序
   *    就是这一步的行序。
   *
   * ## 为什么不能直接用第一步的行序
   *
   * 关联视图是 `base_node_relation` 上的一段 JOIN，行序取决于执行计划：`IN` 列表
   * 短时走 `Seq Scan`（物理序），列表长时走 `iot_node_source_type_source_id_key`
   * 索引（索引序）—— 同一份数据、不同页大小，元素顺序会**变**。
   *
   * 182 上的实测钉住了 JVM 的口径：给「产品1」的三台设备按各种方式改顺序
   * （边的 `create_time` / `sort` / `slot` / `id`、`iot_node.id`），`deviceIds`
   * 一个字都不动；只有设备表本身的物理序与它一致。Jimmer 的 `@OneToMany`
   * 先查 `iot_device`（`id in (…)` 不带 `order by`），关联边只用来做归属判定。
   *
   * 照抄成「先读设备表、再按它过滤」还有第二个收益：`deviceAssociationFilters()`
   * 的 `deleted` / 租户口径作用在同一个 `in (…)` 上，被过滤掉的设备不会留下
   * 「边有、行没有」的空位。
   */
  const links = await db.selects<Row>(DEVICE_PRODUCT_LINK, ['deviceId', 'productId'])
    .whereIn('productId', productIds)
  const linkOfDevice = new Map<string, string[]>()
  for (const link of links) {
    const deviceId = String(link.deviceId)
    linkOfDevice.set(deviceId, [...(linkOfDevice.get(deviceId) ?? []), String(link.productId)])
  }
  const deviceIds = [...linkOfDevice.keys()]
  const devices = await loadByIds<DeviceRow>(
    db,
    DEVICE,
    DEVICE_PROPERTIES,
    deviceIds,
    deviceAssociationFilters(tenantId),
  )
  // 元素顺序 = 设备表的返回序（见上面那段）；`linkOfDevice` 只做归属映射。
  for (const row of devices) {
    const brief = deviceBriefViewOf(row)
    for (const productId of linkOfDevice.get(String(row.id)) ?? []) {
      result.set(productId, [...(result.get(productId) ?? []), brief])
    }
  }
  return result
}

/** 产品的 `devices[]` 元素（无关联、有归一后的 config/displayConfig）。 */
function deviceBriefViewOf(row: DeviceRow): DeviceBriefView {
  const config = normalizeDeviceConfig(row.config)
  const displayConfig = normalizeDisplayConfig(row.displayConfig)
  return {
    id: String(row.id),
    ...optional('name', optionalText(row.name)),
    ...optional('namespace', optionalText(row.namespace)),
    ...optional('nodeType', optionalText(row.nodeType)),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('status', optionalInt(row.status)),
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('activeTime', dateTimeText(row.activeTime)),
    ...optional('address', optionalText(row.address)),
    ...optional('deviceKey', optionalText(row.deviceKey)),
    ...optional('deviceStatus', optionalText(row.deviceStatus)),
    ...optional('image', optionalText(row.image)),
    ...optional('industryType', optionalText(row.industryType)),
    ...optional('installDate', legacyDateText(row.installDate)),
    ...optional('keepaliveTime', optionalInt(row.keepaliveTime)),
    ...optional('latitude', numberOf(row.latitude)),
    ...optional('longitude', numberOf(row.longitude)),
    ...optional('offlineTime', dateTimeText(row.offlineTime)),
    ...optional('onlineTime', dateTimeText(row.onlineTime)),
    ...optional('ratedCurrent', doubleOf(row.ratedCurrent)),
    ...optional('rulePlanId', optionalText(row.rulePlanId)),
    ...optional('serialNumber', optionalText(row.serialNumber)),
    ...optional('topologyLimitCurrent', doubleOf(row.topologyLimitCurrent)),
    ...optional('videoUrl', optionalText(row.videoUrl)),
    ...(config === undefined ? {} : { config }),
    ...(displayConfig === undefined ? {} : { displayConfig }),
  }
}

// ------------------------------------------------------------------ 条件构造

/**
 * 产品读侧条件：`?query=` 一族 + `deleted = 0` + 租户。
 *
 * 顺序不含语义，但保持「查询条件在前、固定条件在后」与本文件其余几处一致，
 * 便于把生成的 SQL 与用例里的期望对照。
 */
function productFilters(conditions: AssetConditions, tenantId: string | null): readonly FieldFilter[] {
  const filters: FieldFilter[] = [...parameterFilters(conditions, PRODUCT_QUERY_FIELDS)]
  filters.push(NOT_DELETED)
  if (tenantId !== null) filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  return filters
}

/**
 * 关联参数（`?categoryId=` / `?productId=`）→ 已强转的 id。
 *
 * 复用 `legacyIdentifier`（`null` → 400 `请求参数 id 不能为空`、非法 → `格式错误`）：
 * 它与 Kotlin 的 `val id: Long? by call.queryParameters` 逐字同口径，只是那个委托对
 * 「没传」回 `null` 而不是报错 —— 所以这里先判「有没有这个参数」，再交给它强转。
 */
function associationParameterOf(conditions: AssetConditions, name: string): string | undefined {
  const values = conditions[name]
  const first = values?.[0]
  if (first === undefined) return undefined
  return legacyIdentifier(first, 'id')
}

// ------------------------------------------------------------------ 标量工具

/** `undefined` → 不产生键；有值 → `{ [key]: value }`（理由见 `system-api/legacy-rows.ts`）。 */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

/** 非 null 的十进制文本清单（去重、保序）。 */
function distinctText(values: readonly unknown[]): readonly string[] {
  const seen = new Set<string>()
  for (const value of values) {
    const text = optionalText(value)
    if (text !== undefined) seen.add(text)
  }
  return [...seen]
}

/**
 * 数字（`numeric` 交回字符串、`double precision` 交回 number，两种都收）。
 *
 * ## `Infinity` / `-Infinity` / `NaN` 必须留下来，不能折成「没有值」
 *
 * 上一版这里是 `Number.isFinite(parsed) ? parsed : undefined` —— 也就是「非有限数
 * 一律当没值」，于是 `optional()` 让**整个键缺席**。那不是格式化差异，是数据丢失：
 * 库里 `rated_current = 'Infinity'` 是 PG 的合法 `double precision` 值
 * （`'Infinity'::float8` 成立），写侧也真的会写进去（实测 `PUT /iot/device/update
 * {"ratedCurrent":"Infinity"}` 两侧都 200 且落库），于是「写得进去、读不出来」。
 *
 * JVM 的口径（`:48099`，四列 × 三值逐格实测）分成**两档**，因为 Jackson 的
 * `Double` 与 `BigDecimal` 序列化不同：
 *
 * | 列 | 库类型 | Jackson 类型 | 库里是非有限数时 |
 * | --- | --- | --- | --- |
 * | `rated_current` / `topology_limit_current` | `double precision` | `Double` | JSON **字符串** `"Infinity"` / `"-Infinity"` / `"NaN"` |
 * | `latitude` / `longitude` | `numeric(19,2)` | `BigDecimal` | **存不进去或读就 500**，见下 |
 *
 * 所以两个函数而不是一个：{@link doubleOf} 保留非有限数为字符串，
 * {@link numberOf}（`BigDecimal` 那一档）继续把非有限数折成「没有值」。
 *
 * `numeric` 那一档的实测（`update … set latitude=…` 直接打库）与早前台账写的
 * 「整键缺席」**不同**，这里按实测重写：
 *
 * | 值 | 能否落进 `numeric(19,2)` | JVM 读该行 |
 * | --- | --- | --- |
 * | `'Infinity'` / `'-Infinity'` | **不能**：`numeric field overflow` | —（永远进不了库） |
 * | `'NaN'` | 能 | **500**：`PSQLException: Bad value for type BigDecimal : NaN` |
 *
 * 也就是说 `numeric` 列上根本不存在「非有限数被读成数字或字符串」的情形：
 * 一种写不进去、另一种读就崩。TS 侧对 `NaN` 给 200 + 键缺席是**有意偏离**
 * （不去复刻一次未捕获异常把整个端点打成 500）；这条记在台账的「有意偏离」里，
 * 不是漏掉的分支。
 *
 * 为什么用**字符串**而不是 `rawJSON('Infinity')`：后者产出的是**非法 JSON**
 * （`{"a":Infinity}` 任何标准解析器都拒），而 JVM 给的是带引号的 `"Infinity"`。
 */
function doubleOf(value: unknown): AssetFiniteNumber | undefined {
  if (value === null || value === undefined) return undefined
  const token = jsonTokenText(value)
  const text = token ?? (typeof value === 'number' ? String(value) : String(value).trim())
  const parsed = Number(text)
  if (Number.isNaN(parsed) && text !== 'NaN') return undefined
  // 非有限数走字符串：`NaN` 与 `±Infinity` 三条都在这一支。
  if (!Number.isFinite(parsed)) {
    return parsed === Infinity ? 'Infinity' : parsed === -Infinity ? '-Infinity' : 'NaN'
  }
  return parsed
}

/**
 * `BigDecimal` 那一档的数字（`numeric` 交回字符串）。
 *
 * 非有限数折成「没有值」是**照 JVM 来的**，不是保守：`new BigDecimal("Infinity")`
 * 抛 `NumberFormatException`，Jimmer 那一层直接判空，于是键缺席。
 */
function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  // 保真标记（`JSON.rawJSON`）上 `String()` / `Number()` 都会抛
  // `TypeError: No default value` —— 它的原型是 `null`，没有 `toString`。
  // 而这一档在 JVM 上本来就是 `Double`，所以取原文再转数值正是要对齐的形状
  // （`2121000000000000009` → `2.121e18`）。
  const token = jsonTokenText(value)
  const parsed = token !== undefined
    ? Number(token)
    : typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

/** 整数（`int` 列；用于 `graphVersion` / `sort` / `type`）。 */
function intOf(value: unknown): number | undefined {
  return optionalInt(value)
}

/**
 * **JSON 原文里**的文本字段 → 可空字符串。
 *
 * `optionalText()` 在保真标记（`JSON.rawJSON`）上会抛 `TypeError: No default value`
 * —— 它的原型是 `null`。而这一档在 JVM 上是「数字 token 读进 `String` 字段」，
 * 给的就是 token 原文，所以这里先取原文。
 */
function jsonTextOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return jsonTokenText(value) ?? String(value)
}

/** **JSON 原文里**的整数字段 → 数值（标记先取原文，理由同 {@link jsonTextOf}）。 */
function jsonIntOf(value: unknown): number | undefined {
  const token = jsonTokenText(value)
  return optionalInt(token ?? value)
}

/** 可空标量 → 可空字符串（`502` → `"502"`，`null` 保持 `null`）。 */
function scalarText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  // 数字 token 在 JVM 上读进 `String` 字段时是**原文**（Jackson 取 token text），
  // 19 位整数不能经 `number` 中转，也不能 `String(标记)`（那会抛）。
  return jsonTokenText(value) ?? String(value)
}

/** JSON 列「没有值」：`null` / `undefined` / 空白串 / `"null"`。 */
function isBlankJson(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value !== 'string') return false
  const text = value.trim()
  return text.length === 0 || text === 'null'
}

/**
 * 一段 JSON 列 → 对象。`undefined` / `null` / 无法解析 / 不是对象 → `undefined`。
 *
 * 两种方言两种形状：PG 的 `jsonb` 已经 parse 成对象，SQLite 的 `TEXT` 是字符串。
 * 数组也当 `undefined`：DTO 是对象，一行脏数据不该让整个响应 500。
 */
function jsonObjectOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (value === null || value === undefined) return undefined
  let parsed: unknown = value
  if (typeof value === 'string') {
    const text = value.trim()
    if (text.length === 0 || text === 'null') return undefined
    // **不能**用 `JSON.parse`：这些列在 PG 上是 `jsonb`，`readAs: 'text'` 之后
    // 交回的是库自己的渲染文本，其中 19 位整数一过 `JSON.parse` 就舍成附近另一个数
    // （`2121000000000000009` → `2121000000000000000`），而 JVM（Jackson 的
    // `Long` / `Object` 通道）给的是原文 —— 那是值错，不是格式差异。
    // 保真解析只把「两种写法不同」的 token 换成 `JSON.rawJSON` 标记，
    // 普通 `1` 仍是 `number`，下面 `numberOf()` / `optionalInt()` 的判据不受影响。
    try {
      parsed = parseJsonPreservingNumbers(text)
    } catch {
      return undefined
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  // 标记（`JSON.rawJSON`）不是容器：一个数字列不该被当成「对象」而给出 `{}`。
  if (jsonTokenText(parsed) !== undefined) return undefined
  return parsed as Readonly<Record<string, unknown>>
}
