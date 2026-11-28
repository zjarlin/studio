/**
 * 「产品与设备」读侧：产品/设备的 `page` / `get` / `simple-list`，
 * 两张分类树的 `tree` / `simple-list`，以及装配视图的 `revision`。
 *
 * 对应 Kotlin 的通用 `PersistentCrudOperations` 读半边 +
 * `PersistentGraphOperations.findGraph().toTree()`。四个 Controller 都是
 * `GraphController`，所以分类 `tree` 走 `base_node_relation` 的 `contains` 边，
 * 不是分类表上的 `parent_id`（那列已经被迁移删掉，见 `../entities.ts`）。
 *
 * ## 读侧只用 `grm-db` 的端口
 *
 * - `db.queries()`：条件由 `system-api` 的强转判据产出 `FieldFilter[]`，投影写
 *   **模型属性名**（驼峰）。19 位雪花号的 `cast(… as text)` 由描述符自动加，
 *   不再在业务里手写 `CAST(x AS TEXT)`；
 * - `db.selects()`：`DeviceCategoryMapping` 是复合主键表，建不出模型（见
 *   `grm-db/model.ts`），只能按描述符读。
 *
 * 以前这里每条查询都要拼一份 `QueryBuilder` + 别名 + 列清单；现在「读哪几列」
 * 集中在 {@link PRODUCT_PROPERTIES} / {@link DEVICE_PROPERTIES} 两处，
 * 条件与投影共用同一份属性名口径。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type FieldFilter } from '@zjarlin/grm-db/backend'
import {
  dateTimeText,
  optional,
  optionalInt,
  parameterFilters,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import type {
  AssetConditions,
  AssetPage,
  CategoryTreeNode,
  CategoryView,
  DeviceAssemblyView,
  DeviceView,
  ProductView,
} from '../model/asset-model.ts'
import {
  filterCategoryTree,
  projectCategoryTree,
  type CategoryEdgeRow,
  type CategoryNodeRow,
} from './category-tree.ts'

/**
 * 本包读侧需要的连接面。
 *
 * 只收 `queries` / `selects` 两项：`writes()` / `registerModels()` /
 * `useDriver()` 不该出现在业务实现里 —— 少几把刀，就没人会「顺手」在业务里
 * 换驱动或建模型。写侧需要的端口在 `asset-write.ts` 单独声明。
 */
export type AssetDbConnection = Pick<Db, 'queries' | 'selects'>

const PRODUCT_ENTITY = 'IotProduct'
const DEVICE_ENTITY = 'IotDevice'
const PRODUCT_CATEGORY_ENTITY = 'IotProductCategory'
const DEVICE_CATEGORY_ENTITY = 'IotDeviceCategory'
const DEVICE_CATEGORY_MAPPING_ENTITY = 'DeviceCategoryMapping'
const RELATION_ENTITY = 'BaseNodeRelation'

/** `Int.MAX_VALUE`：Jimmer 用它以及 `-1` / `0` 表示「不限」。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, 2147483647])

/**
 * `MODEL:iotProduct.queryFields`：契约里是 `name LIKE` / `categoryId EQ` / `model EQ`。
 * 顺序逐字照抄契约 —— 两个参数都非法时先报靠前的那个。
 *
 * `property` 写模型属性名（驼峰），不是列名 —— 列名由命名策略给。
 */
const PRODUCT_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'categoryId', property: 'categoryId', kind: 'long', errorName: 'categoryId' },
  { parameter: 'model', property: 'model', kind: 'text', errorName: 'model' },
]

/**
 * `MODEL:iotDevice.queryFields`：关键词参数名是 **`deviceName`**（不是 `name`），
 * 与 `asset-tree.mjs` 的 `deviceQuery()` 一致；`categoryIds` 的查询参数名是 `categoryId`，
 * 但设备与分类是多对多，条件走 `device_category_mapping` 子查询，单独在 `where` 里拼。
 */
const DEVICE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'serialNumber', property: 'serialNumber', kind: 'text', errorName: 'serialNumber' },
  { parameter: 'productId', property: 'productId', kind: 'long', errorName: 'productId' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
]

/**
 * 产品投影：属性名与 `IotProduct` 描述符一致，`id` 自动 cast 成文本。
 *
 * `remark` 只在 `ProductView` 契约里存在，`iot_product` 没有这一列（见
 * `../entities.ts`）；把它写进投影会在 `queries()` 校验属性时直接抛
 * `模型 IotProduct 没有属性 remark`，症状是整个产品端点 500。
 */
const PRODUCT_PROPERTIES: readonly string[] = [
  'id', 'name', 'productKey', 'categoryId', 'manufacturer', 'model', 'icon',
  'description', 'image', 'state', 'nodeType', 'namespace',
  'createTime', 'updateTime',
]

/** 设备投影：属性名与 `IotDevice` 描述符一致。 */
const DEVICE_PROPERTIES: readonly string[] = [
  'id', 'name', 'deviceKey', 'serialNumber', 'industryType', 'address', 'image',
  'videoUrl', 'status', 'deviceStatus', 'keepaliveTime', 'latitude', 'longitude',
  'installDate', 'productId', 'nodeType', 'namespace', 'createTime', 'updateTime',
]

/** 分类投影：`device_category` 没有 `sort` 列，取属性时按种类裁掉。 */
const CATEGORY_PROPERTIES: readonly string[] = ['id', 'name', 'namespace', 'nodeType', 'sort']

/** `base_node_relation` 的 `contains` 边所需的三列。 */
const RELATION_PROPERTIES: readonly string[] = ['fromNodeId', 'toNodeId', 'graphVersion']

/** `queries()` 返回的键是属性名（驼峰），与以前的 snake_case 输出别名不同。 */
interface ProductRow {
  readonly id: unknown
  readonly name: unknown
  readonly productKey: unknown
  readonly categoryId: unknown
  readonly manufacturer: unknown
  readonly model: unknown
  readonly icon: unknown
  readonly description: unknown
  readonly remark: unknown
  readonly image: unknown
  readonly state: unknown
  readonly nodeType: unknown
  readonly namespace: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
}

/** `@Formula` 的 `deviceCount` 由一次分组读补齐，不进 `queries()` 的投影。 */
interface ProductWithCount extends ProductRow {
  readonly deviceCount: number
}

interface DeviceRow {
  readonly id: unknown
  readonly name: unknown
  readonly deviceKey: unknown
  readonly serialNumber: unknown
  readonly industryType: unknown
  readonly address: unknown
  readonly image: unknown
  readonly videoUrl: unknown
  readonly status: unknown
  readonly deviceStatus: unknown
  readonly keepaliveTime: unknown
  readonly latitude: unknown
  readonly longitude: unknown
  readonly installDate: unknown
  readonly productId: unknown
  readonly nodeType: unknown
  readonly namespace: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
}

interface CategoryRow {
  readonly id: unknown
  readonly name: unknown
  readonly namespace: unknown
  readonly nodeType: unknown
  readonly sort?: unknown
}

/** `base_node_relation` 的一条 `contains` 边（`graphVersion` 用于版本收敛）。 */
interface RelationRow {
  readonly fromNodeId: unknown
  readonly toNodeId: unknown
  readonly graphVersion: unknown
}

/** 分类树端点的查询参数（Kotlin `GraphController.get("/tree")`）。 */
export interface CategoryTreeQuery {
  /** 命名空间过滤；缺省 = 不过这层（分类都由 `nodeType` 区分）。 */
  readonly namespace?: string
  /** 名称关键词，服务端裁剪（与前端 `el-tree.filter()` 同口径）。 */
  readonly keyword?: string
  /** 类型流（`A,B` 或重复参数），取值见 {@link projectCategoryTree}。 */
  readonly nodeTypeFlow?: readonly string[]
}

/**
 * 产品与设备读服务。
 *
 * 方法名与 `shared/IotDeviceService` 一一对上（但只实现前端真正调用的那些，
 * 详见 `README` 的「范围」一节）；不实现的 15 个方法在 Controller 层根本不注册，
 * 因此打过去是 404（`请求地址不存在`），不是 200 空数据。
 */
@Single()
export class AssetReadService {
  constructor(@inject(GRM_DB) private readonly db: AssetDbConnection) {}

  // ---------------------------------------------------------------- 产品

  /**
   * `GET /iot/product/page`。`tenantId` 是 `visit-tenant-id`（缺省由登录主体补齐），
   * 对齐 Kotlin `TenantFilter`：`tenant_id = visitTenantId`；为 `null` 时不过滤。
   */
  async productPage(
    pageNo: number,
    pageSize: number,
    conditions: AssetConditions = {},
    tenantId: number | null = null,
  ): Promise<AssetPage<ProductView>> {
    const filters = this.productWhere(conditions, tenantId)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.productRows(filters, PRODUCT_ORDER_BY_ID_DESC)
      return { list: rows.map(productViewOf), total: String(rows.length) }
    }
    if (pageNo < 1) return { list: [], total: '0' }
    const offset = (pageNo - 1) * pageSize
    const total = await this.db.queries<ProductRow>(PRODUCT_ENTITY, PRODUCT_PROPERTIES).count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) return { list: [], total: String(total) }
    const rows = await this.productRows(filters, PRODUCT_ORDER_BY_ID_DESC, { limit: pageSize, offset })
    return { list: rows.map(productViewOf), total: String(total) }
  }

  /** `GET /iot/product/get?id=`。不存在的行（含不属于当前租户）回 `null`。 */
  async productGet(id: string, tenantId: number | null = null): Promise<ProductView | null> {
    const rows = await this.productRows(
      [{ kind: 'equals', property: 'id', value: id }, ...tenantFilters(tenantId)],
      [], { limit: 1 },
    )
    return rows.length === 0 ? null : productViewOf(rows[0]!)
  }

  /** `GET /iot/product/simple-list`（产品表单不调用，留给通用消费者）。 */
  async productSimpleList(
    conditions: AssetConditions = {},
    tenantId: number | null = null,
  ): Promise<readonly ProductView[]> {
    const rows = await this.productRows(this.productWhere(conditions, tenantId))
    return rows.map(productViewOf)
  }

  // ---------------------------------------------------------------- 设备

  /**
   * `GET /iot/device/page`。
   *
   * `deviceName` 与 `categoryId` 两条件单独拼：`deviceName` 是 like 且参数名不等于列名，
   * `categoryId` 走多对多中间表（契约 `queryFields` 里写的是 `categoryIds EQ`，但前端
   * 只用单选的一个 `categoryId` 过滤）。
   */
  async devicePage(
    pageNo: number,
    pageSize: number,
    conditions: AssetConditions = {},
    tenantId: number | null = null,
  ): Promise<AssetPage<DeviceView>> {
    const filters = [
      ...this.deviceWhere(conditions, tenantId),
      ...await this.deviceCategoryFilter(conditions),
    ]
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.deviceRows(filters, DEVICE_ORDER_BY_ID_DESC)
      return { list: await this.decorateDevices(rows, tenantId), total: String(rows.length) }
    }
    if (pageNo < 1) return { list: [], total: '0' }
    const offset = (pageNo - 1) * pageSize
    const total = await this.db.queries<DeviceRow>(DEVICE_ENTITY, DEVICE_PROPERTIES).count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) return { list: [], total: String(total) }
    const rows = await this.deviceRows(filters, DEVICE_ORDER_BY_ID_DESC, { limit: pageSize, offset })
    return { list: await this.decorateDevices(rows, tenantId), total: String(total) }
  }

  /** `GET /iot/device/get?id=`。带上分类回显与产品名，供表单/详情用。 */
  async deviceGet(id: string, tenantId: number | null = null): Promise<DeviceView | null> {
    const rows = await this.deviceRows(
      [{ kind: 'equals', property: 'id', value: id }, ...tenantFilters(tenantId)],
      [], { limit: 1 },
    )
    const row = rows[0]
    if (row === undefined) return null
    const [decorated] = await this.decorateDevices([row], tenantId)
    return decorated ?? null
  }

  // ---------------------------------------------------------------- 分类

  /**
   * `GET /iot/product-category/tree` / `GET /iot/device-category/tree`。
   *
   * 对齐 Kotlin `GraphController` 的 `get("/tree")`：
   * `findGraph(namespace, graphId, graphVersion, relation)` → `toTree(nodeTypeFlow)`
   * → `filterTree(keyword)`。本包只服务分类，所以 `graphId` / `graphVersion` /
   * `relation` 三个参数固定成「`graph_id IS NULL` 的 `contains` 边」，
   * 其余三个（`namespace` / `nodeTypeFlow` / `keyword`）透传。
   *
   * 返回的树节点 `children` 恒为数组（与 `CategorySource` 的 el-tree 对接）。
   */
  async categoryTree(
    kind: 'product' | 'device',
    query: CategoryTreeQuery = {},
  ): Promise<readonly CategoryTreeNode[]> {
    const rows = await this.db.queries<CategoryRow>(categoryEntity(kind), categoryProperties(kind)).list({
      // 与 Kotlin `sortedNodes()` 一致：先按 sort（null 末尾），再按 id。
      orders: kind === 'product'
        ? [{ property: 'sort', direction: 'asc' }, { property: 'id', direction: 'asc' }]
        : [{ property: 'id', direction: 'asc' }],
    })
    const relations = await this.db.queries<RelationRow>(RELATION_ENTITY, RELATION_PROPERTIES).list({
      filters: [{ kind: 'equals', property: 'relation', value: 'contains' }],
      // `graph_id IS NULL`：`FieldFilter` 没有 isNull 判据，用端口的谓词构造器。
      where: (table) => (table as unknown as RelationTable).graphId.isNull() as never,
    })
    const tree = projectCategoryTree(
      rows.map(categoryRowOf),
      relations.map(relationRowOf),
      {
        ...(query.namespace === undefined ? {} : { namespace: query.namespace }),
        ...(query.nodeTypeFlow === undefined ? {} : { nodeTypeFlow: query.nodeTypeFlow }),
      },
    )
    return filterCategoryTree(tree, query.keyword)
  }

  /** `GET /iot/device-category/simple-list`（设备表单的分类候选项）。 */
  async deviceCategorySimpleList(): Promise<readonly CategoryView[]> {
    const rows = await this.db.queries<CategoryRow>(
      DEVICE_CATEGORY_ENTITY, categoryProperties('device'),
    ).list({ orders: [{ property: 'id', direction: 'asc' }] })
    return rows.map(categoryViewOf)
  }

  /** `GET /iot/product-category/get` / `GET /iot/device-category/get`。 */
  async categoryGet(kind: 'product' | 'device', id: string): Promise<CategoryView | null> {
    const rows = await this.db.queries<CategoryRow>(categoryEntity(kind), categoryProperties(kind)).range({
      filters: [{ kind: 'equals', property: 'id', value: id }],
      limit: 1,
    })
    const row = rows[0]
    return row === undefined ? null : categoryViewOf(row)
  }

  // ---------------------------------------------------------------- 装配

  /**
   * `GET /iot/device/assembly?id=`。
   *
   * 前端只读 `revision`，并在随后 `apply-product` 时原样带回做乐观锁。真正的装配
   * 状态在 `iot_assembly_state`（uuid 主键 + 图节点），本包不迁移装配域；这里用
   * `iot_device.product_id` 的当前值译成一个稳定 revision —— 前端的那次调用包在
   * try/catch 里（失败只 warning），所以「按当前绑定译一个版本号」足够让
   * 「新建设备归入产品」这条链路走通，不引入对 `iot_node` / UUID 的依赖。
   */
  async deviceAssembly(id: string): Promise<DeviceAssemblyView> {
    const rows = await this.db.queries<DeviceRow>(DEVICE_ENTITY, ['productId', 'updateTime']).list({
      filters: [{ kind: 'equals', property: 'id', value: id }],
    })
    const row = rows[0]
    return { revision: revisionOf(row?.productId, row?.updateTime) }
  }

  // ---------------------------------------------------------------- 私有

  /**
   * 产品查询条件 + 租户隔离；`count` 与 `list` 共用同一组过滤判据。
   *
   * `parameterFilters()` 走的是 `system-api` 那份与 DB 无关的强转判据
   * （顺序、错误文案、越界都逐字对齐旧协议），这里只把「列名」换成「属性名」。
   */
  private productWhere(conditions: AssetConditions, tenantId: number | null): readonly FieldFilter[] {
    return [
      ...parameterFilters(conditions, PRODUCT_QUERY_FIELDS),
      ...tenantFilters(tenantId),
    ]
  }

  /** 设备查询条件 + 租户隔离；`deviceName` / `categoryId` 两条件保持原判据。 */
  private deviceWhere(conditions: AssetConditions, tenantId: number | null): readonly FieldFilter[] {
    const filters: FieldFilter[] = [
      ...parameterFilters(conditions, DEVICE_QUERY_FIELDS),
      ...tenantFilters(tenantId),
    ]
    const keyword = conditions.deviceName?.[0]
    if (keyword !== undefined && keyword.length > 0) {
      filters.push({ kind: 'contains', property: 'name', value: keyword })
    }
    return filters
  }

  /**
   * `device_category_mapping` 的 `categoryId` 条件：先按描述符读中间表，
   * 得到设备 id 集合，再作为 `oneOf` 判据挂到设备查询上。
   *
   * 复合主键表没有模型，走不了 `queries()` 的子查询/谓词，所以这里是两次读，
   * 而不是把 `m.device_id = d.id` 拼进 SQL。空集合渲染成恒假（`oneOf([])`），
   * 与旧实现的 `EXISTS (…)` 在「没有关联」时同样回 0 行。
   */
  private async deviceCategoryFilter(conditions: AssetConditions): Promise<readonly FieldFilter[]> {
    const categoryId = conditions.categoryId?.[0]
    if (categoryId === undefined || categoryId.length === 0) return []
    const links = await this.db.selects<{ readonly deviceId: unknown }>(
      DEVICE_CATEGORY_MAPPING_ENTITY, ['deviceId'],
    ).where({ categoryId })
    return [{ kind: 'oneOf', property: 'id', value: links.map((row) => String(row.deviceId)) }]
  }

  private async productRows(
    filters: readonly FieldFilter[],
    orders: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<ProductWithCount[]> {
    const port = this.db.queries<ProductRow>(PRODUCT_ENTITY, PRODUCT_PROPERTIES)
    const options = { filters, orders }
    const rows = page === undefined
      ? await port.list(options)
      : await port.range({ ...options, limit: page.limit, offset: page.offset ?? 0 })
    const counts = await this.deviceCountsOf(rows.map((row) => String(row.id)))
    return rows.map((row) => ({ ...row, deviceCount: counts.get(String(row.id)) ?? 0 }))
  }

  /**
   * Kotlin 的 `@Formula deviceCount` 用一次按 `productId` 分组的读代替相关子查询：
   * 既有行才查，空集合不发光 SQL；两种方言都由 `oneOf` 渲染层处理。
   */
  private async deviceCountsOf(productIds: readonly string[]): Promise<ReadonlyMap<string, number>> {
    if (productIds.length === 0) return new Map()
    const rows = await this.db.queries<{ readonly productId: unknown }>(DEVICE_ENTITY, ['productId']).list({
      filters: [{ kind: 'oneOf', property: 'productId', value: productIds }],
    })
    const counts = new Map<string, number>()
    for (const row of rows) {
      if (row.productId === null || row.productId === undefined) continue
      const id = String(row.productId)
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }

  private async deviceRows(
    filters: readonly FieldFilter[],
    orders: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<DeviceRow[]> {
    const port = this.db.queries<DeviceRow>(DEVICE_ENTITY, DEVICE_PROPERTIES)
    const options = { filters, orders }
    return page === undefined
      ? await port.list(options)
      : await port.range({ ...options, limit: page.limit, offset: page.offset ?? 0 })
  }

  /** 给设备行补 `categoryIds` / `categories` 与 `product`。批量查，避免 N+1。 */
  private async decorateDevices(
    rows: readonly DeviceRow[],
    tenantId: number | null,
  ): Promise<readonly DeviceView[]> {
    if (rows.length === 0) return []
    const ids = rows.map((row) => String(row.id))
    const [categories, products] = await Promise.all([
      this.deviceCategoriesOf(ids),
      this.productsOf(rows, tenantId),
    ])
    return rows.map((row) => {
      const id = String(row.id)
      const cats = categories.get(id) ?? []
      const productId = row.productId === null || row.productId === undefined ? null : String(row.productId)
      const view: DeviceView = {
        ...deviceViewOf(row),
        categoryIds: cats.map((cat) => cat.id),
        categories: cats,
      }
      const product = productId === null ? undefined : products.get(productId)
      if (product !== undefined) {
        return { ...view, product }
      }
      return view
    })
  }

  /** 一次查出这批设备的全部分类。 */
  private async deviceCategoriesOf(
    deviceIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly { readonly id: string; readonly name?: string }[]>> {
    if (deviceIds.length === 0) return new Map()
    const links = await this.db.selects<{
      readonly deviceId: unknown
      readonly categoryId: unknown
    }>(DEVICE_CATEGORY_MAPPING_ENTITY, ['deviceId', 'categoryId']).whereIn('deviceId', deviceIds)
    const categoryIds = [...new Set(links.map((row) => String(row.categoryId)))]
    const names = categoryIds.length === 0
      ? new Map<string, unknown>()
      : new Map((await this.db.queries<{ readonly id: unknown; readonly name: unknown }>(
        DEVICE_CATEGORY_ENTITY, ['id', 'name'],
      ).list({ filters: [{ kind: 'oneOf', property: 'id', value: categoryIds }] }))
        .map((row) => [String(row.id), row.name]))
    const result = new Map<string, { readonly id: string; readonly name?: string }[]>()
    for (const row of links) {
      const key = String(row.deviceId)
      const id = String(row.categoryId)
      const list = result.get(key) ?? []
      list.push({ id, ...optional('name', textOrUndefined(names.get(id))) })
      result.set(key, list)
    }
    return result
  }

  /** 一次查出这批设备引用的产品名。 */
  private async productsOf(
    rows: readonly DeviceRow[],
    tenantId: number | null,
  ): Promise<ReadonlyMap<string, { readonly id: string; readonly name?: string }>> {
    const ids = [...new Set(
      rows
        .map((row) => row.productId)
        .filter((value): value is unknown => value !== null && value !== undefined)
        .map(String),
    )]
    if (ids.length === 0) return new Map()
    const found = await this.db.queries<{ readonly id: unknown; readonly name: unknown }>(
      PRODUCT_ENTITY, ['id', 'name'],
    ).list({
      filters: [
        { kind: 'oneOf', property: 'id', value: ids },
        ...tenantFilters(tenantId),
      ],
    })
    return new Map(found.map((row) => [String(row.id), {
      id: String(row.id),
      ...optional('name', textOrUndefined(row.name)),
    }]))
  }
}

/** `queries()` 的 `where` 构造器收的是弱类型 table，这里声明实际用到的列。 */
interface RelationTable {
  readonly graphId: { isNull(): unknown }
}

/**
 * Kotlin `TenantFilter` 的 SQL 等价物：`visitTenantId` 非空时严格
 * `tenant_id = visitTenantId`，为空时不过滤。
 */
function tenantFilters(tenantId: number | null | undefined): readonly FieldFilter[] {
  if (tenantId === null || tenantId === undefined || !Number.isSafeInteger(tenantId)) return []
  return [{ kind: 'equals', property: 'tenantId', value: tenantId }]
}

function categoryEntity(kind: 'product' | 'device'): string {
  return kind === 'product' ? PRODUCT_CATEGORY_ENTITY : DEVICE_CATEGORY_ENTITY
}

function categoryProperties(kind: 'product' | 'device'): readonly string[] {
  return kind === 'product' ? CATEGORY_PROPERTIES : CATEGORY_PROPERTIES.filter((name) => name !== 'sort')
}

/** `id DESC`：通用 CRUD `page` 的排序（无 `defaultOrders` 的兜底）。 */
const PRODUCT_ORDER_BY_ID_DESC: readonly { readonly property: string; readonly direction: 'desc' }[] = [
  { property: 'id', direction: 'desc' },
]
const DEVICE_ORDER_BY_ID_DESC: readonly { readonly property: string; readonly direction: 'desc' }[] = [
  { property: 'id', direction: 'desc' },
]

function productViewOf(row: ProductWithCount): ProductView {
  const view: ProductView = {
    id: String(row.id),
    ...optional('name', textOrUndefined(row.name)),
    ...optional('productKey', textOrUndefined(row.productKey)),
    ...optional('categoryId', idOrUndefined(row.categoryId)),
    ...optional('manufacturer', textOrUndefined(row.manufacturer)),
    ...optional('model', textOrUndefined(row.model)),
    ...optional('icon', textOrUndefined(row.icon)),
    ...optional('description', textOrUndefined(row.description)),
    ...optional('remark', textOrUndefined(row.remark)),
    ...optional('image', textOrUndefined(row.image)),
    ...optional('state', optionalInt(row.state)),
    ...optional('nodeType', textOrUndefined(row.nodeType)),
    ...optional('namespace', textOrUndefined(row.namespace)),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
  }
  const count = Number(row.deviceCount)
  if (Number.isFinite(count)) {
    return { ...view, deviceCount: count }
  }
  return view
}

function deviceViewOf(row: DeviceRow): DeviceView {
  return {
    id: String(row.id),
    ...optional('name', textOrUndefined(row.name)),
    ...optional('deviceKey', textOrUndefined(row.deviceKey)),
    ...optional('serialNumber', textOrUndefined(row.serialNumber)),
    ...optional('industryType', textOrUndefined(row.industryType)),
    ...optional('address', textOrUndefined(row.address)),
    ...optional('image', textOrUndefined(row.image)),
    ...optional('videoUrl', textOrUndefined(row.videoUrl)),
    ...optional('status', optionalInt(row.status)),
    ...optional('deviceStatus', textOrUndefined(row.deviceStatus)),
    ...optional('keepaliveTime', optionalInt(row.keepaliveTime)),
    ...optional('latitude', numberOrNull(row.latitude)),
    ...optional('longitude', numberOrNull(row.longitude)),
    ...optional('installDate', dateOrNull(row.installDate)),
    ...optional('productId', idOrUndefined(row.productId)),
    ...optional('nodeType', textOrUndefined(row.nodeType)),
    ...optional('namespace', textOrUndefined(row.namespace)),
    ...optional('createTime', dateTimeText(row.createTime)),
    ...optional('updateTime', dateTimeText(row.updateTime)),
  }
}

/**
 * 四个「读出来可能是空」的取值器一律回 `undefined` 而不是 `null`。
 *
 * 理由不是风格：`ProductView` / `DeviceView` 的可选字段在
 * `exactOptionalPropertyTypes` 下是 `name?: string`（**不含** `null`），
 * 而 `optional('name', value)` 会把 `V` 原样搬进结果类型。回 `null` 时
 * `{ name?: string | null }` 与 `name?: string` 不相容，报 TS2375 / TS2379 ——
 * 那意味着「空」在契约里只有一种写法：字段缺席。
 */
function textOrUndefined(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

function idOrUndefined(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

function numberOrNull(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function dateOrNull(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

/**
 * 行 → 投影输入。
 *
 * 这三个 `…Of()` 是**库形状**与**领域形状**之间的唯一转换点：投影模块只认字符串 id /
 * 数字 sort，不认识两种方言对 `bigint` 的返回差异。
 */
function categoryRowOf(row: CategoryRow): CategoryNodeRow {
  const sort = optionalInt(row.sort)
  return {
    id: String(row.id),
    ...(textOrUndefined(row.name) === undefined ? {} : { name: textOrUndefined(row.name)! }),
    ...(textOrUndefined(row.namespace) === undefined ? {} : { namespace: textOrUndefined(row.namespace)! }),
    ...(textOrUndefined(row.nodeType) === undefined ? {} : { nodeType: textOrUndefined(row.nodeType)! }),
    ...(sort === undefined ? {} : { sort }),
  }
}

function relationRowOf(row: RelationRow): CategoryEdgeRow {
  const version = optionalInt(row.graphVersion)
  return {
    fromNodeId: String(row.fromNodeId),
    toNodeId: String(row.toNodeId),
    ...(version === undefined ? {} : { graphVersion: version }),
  }
}

function categoryViewOf(row: CategoryRow): CategoryView {
  return {
    id: String(row.id),
    ...optional('name', textOrUndefined(row.name)),
    ...optional('namespace', textOrUndefined(row.namespace)),
    ...optional('nodeType', textOrUndefined(row.nodeType)),
    ...optional('sort', optionalInt(row.sort)),
  }
}

/** revision = 当前产品编号 + 更新时间的文本；绑定变化后自然不同（乐观锁）。 */
function revisionOf(productId: unknown, updateTime: unknown): string {
  const product = productId === null || productId === undefined ? 'none' : String(productId)
  const time = dateTimeText(updateTime) ?? 'none'
  return `${product}@${time}`
}
