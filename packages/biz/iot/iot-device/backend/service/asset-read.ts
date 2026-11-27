/**
 * 「产品与设备」读侧：产品/设备的 `page` / `get` / `simple-list`，
 * 两张分类树的 `tree` / `simple-list`，以及装配视图的 `revision`。
 *
 * 对应 Kotlin 的通用 `PersistentCrudOperations` 读半边 +
 * `PersistentGraphOperations.findGraph().toTree()`。四个 Controller 都是
 * `GraphController`，所以分类 `tree` 走 `base_node_relation` 的 `contains` 边，
 * 不是分类表上的 `parent_id`（那列已经被迁移删掉，见 `../entities.ts`）。
 *
 * 读侧的所有数字编号列都 `CAST(... AS TEXT)`：pg 交字符串、sql.js 交 number，
 * 19 位雪花号在后者会被舍成同一个 double。时间用 `dateTimeText()` 归一成
 * `yyyy-MM-dd HH:mm:ss`，不让 `Date.toString()` 的本地格式漏到前端。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import type { LegacyQueryBuilder as SelectQueryBuilder, ObjectLiteral } from '@zjarlin/ts-grm-ext'
import {
  andCondition,
  type ConditionClause,
  countRows,
  type Ordering,
  readRows,
} from '@zjarlin/ts-grm-ext'
import {
  dateTimeText,
  optional,
  optionalInt,
  parameterConditions,
  type QueryFieldSpec,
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

/** 本模块只需要连接的这三项；收窄签名避免有人顺手写裸 SQL。 */
export type AssetDbConnection = Pick<LegacyDbConnection, 'dialect' | 'manager' | 'transaction'>

const PRODUCT_ENTITY = 'IotProduct'
const PRODUCT_ALIAS = 'p'
const PRODUCT_CATEGORY_ENTITY = 'IotProductCategory'
const DEVICE_ENTITY = 'IotDevice'
const DEVICE_ALIAS = 'd'
const DEVICE_CATEGORY_ENTITY = 'IotDeviceCategory'
const DEVICE_CATEGORY_MAPPING_ENTITY = 'DeviceCategoryMapping'

/** `Int.MAX_VALUE`：Jimmer 用它以及 `-1` / `0` 表示「不限」。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, 2147483647])

/**
 * `MODEL:iotProduct.queryFields`：契约里是 `name LIKE` / `categoryId EQ` / `model EQ`。
 * 顺序逐字照抄契约 —— 两个参数都非法时先报靠前的那个。
 */
const PRODUCT_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'name', column: 'p.name', kind: 'like', errorName: 'name' },
  { parameter: 'categoryId', column: 'p.categoryId', kind: 'long', errorName: 'categoryId' },
  { parameter: 'model', column: 'p.model', kind: 'text', errorName: 'model' },
]

/**
 * `MODEL:iotDevice.queryFields`：关键词参数名是 **`deviceName`**（不是 `name`），
 * 与 `asset-tree.mjs` 的 `deviceQuery()` 一致；`categoryIds` 的查询参数名是 `categoryId`，
 * 但设备与分类是多对多，条件走 `device_category_mapping` 子查询，单独在 `where` 里拼。
 */
const DEVICE_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'serialNumber', column: 'd.serialNumber', kind: 'text', errorName: 'serialNumber' },
  { parameter: 'productId', column: 'd.productId', kind: 'long', errorName: 'productId' },
  { parameter: 'status', column: 'd.status', kind: 'int', errorName: 'status' },
]

const PRODUCT_COLUMNS = [
  { select: 'CAST(p.id AS TEXT)', as: 'id' },
  { select: 'p.name', as: 'name' },
  { select: 'p.productKey', as: 'productKey' },
  { select: 'p.categoryId', as: 'categoryId' },
  { select: 'p.manufacturer', as: 'manufacturer' },
  { select: 'p.model', as: 'model' },
  { select: 'p.icon', as: 'icon' },
  { select: 'p.description', as: 'description' },
  { select: 'p.remark', as: 'remark' },
  { select: 'p.image', as: 'image' },
  { select: 'p.state', as: 'state' },
  { select: 'p.nodeType', as: 'nodeType' },
  { select: 'p.namespace', as: 'namespace' },
  { select: 'p.createTime', as: 'create_time' },
  { select: 'p.updateTime', as: 'update_time' },
  // `deviceCount` 在 Kotlin 是 `@Formula`。用相关子查询在两种方言上算同一件事，
  // 比再查一遍视图（SQLite 迁移链里视图是否在取决于方言）稳。
  { select: '(SELECT COUNT(*) FROM iot_device c WHERE c.product_id = p.id)', as: 'deviceCount' },
] as const

const DEVICE_COLUMNS = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
  { select: 'd.name', as: 'name' },
  { select: 'd.deviceKey', as: 'deviceKey' },
  { select: 'd.serialNumber', as: 'serialNumber' },
  { select: 'd.industryType', as: 'industryType' },
  { select: 'd.address', as: 'address' },
  { select: 'd.image', as: 'image' },
  { select: 'd.videoUrl', as: 'videoUrl' },
  { select: 'd.status', as: 'status' },
  { select: 'd.deviceStatus', as: 'deviceStatus' },
  { select: 'd.keepaliveTime', as: 'keepaliveTime' },
  { select: 'd.latitude', as: 'latitude' },
  { select: 'd.longitude', as: 'longitude' },
  { select: 'd.installDate', as: 'install_date' },
  { select: 'd.productId', as: 'productId' },
  { select: 'd.nodeType', as: 'nodeType' },
  { select: 'd.namespace', as: 'namespace' },
  { select: 'd.createTime', as: 'create_time' },
  { select: 'd.updateTime', as: 'update_time' },
] as const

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
  readonly create_time: unknown
  readonly update_time: unknown
  readonly deviceCount: unknown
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
  readonly install_date: unknown
  readonly productId: unknown
  readonly nodeType: unknown
  readonly namespace: unknown
  readonly create_time: unknown
  readonly update_time: unknown
}

interface CategoryRow {
  readonly id: unknown
  readonly name: unknown
  readonly namespace: unknown
  readonly node_type: unknown
  readonly sort?: unknown
}

/** `base_node_relation` 的一条 `contains` 边（`graph_version` 用于版本收敛）。 */
interface RelationRow {
  readonly from_node_id: unknown
  readonly to_node_id: unknown
  readonly graph_version: unknown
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
  private readonly db: AssetDbConnection

  /**
   * 连接由容器给：`@inject(GRM_DB)` 拿到的是 ts-grm 的服务，这里立刻用
   * `legacyDbOf()` 收窄成读写用的 `manager()` / `transaction()` / `dialect`
   * 三件套。宿主因此不需要知道本包读过哪几张表 —— 它只负责绑 `GRM_DB`。
   */
  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  private get dialect(): string {
    return this.db.dialect
  }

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
    const where = this.productWhere(conditions, tenantId)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.productRows(where, PRODUCT_ORDER_BY_ID_DESC)
      return { list: rows.map(productViewOf), total: String(rows.length) }
    }
    if (pageNo < 1) return { list: [], total: '0' }
    const offset = (pageNo - 1) * pageSize
    const total = String(await countRows({
      manager: this.db.manager(), entity: PRODUCT_ENTITY, alias: PRODUCT_ALIAS, where,
    }))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) return { list: [], total }
    const rows = await this.productRows(where, PRODUCT_ORDER_BY_ID_DESC, { limit: pageSize, offset })
    return { list: rows.map(productViewOf), total }
  }

  /** `GET /iot/product/get?id=`。不存在的行（含不属于当前租户）回 `null`。 */
  async productGet(id: string, tenantId: number | null = null): Promise<ProductView | null> {
    const rows = await this.productRows(
      (qb) => withTenant(qb.where('CAST(p.id AS TEXT) = :id', { id }), PRODUCT_ALIAS, tenantId),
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
    const where = this.deviceWhere(conditions, tenantId)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.deviceRows(where, DEVICE_ORDER_BY_ID_DESC)
      return { list: await this.decorateDevices(rows, tenantId), total: String(rows.length) }
    }
    if (pageNo < 1) return { list: [], total: '0' }
    const offset = (pageNo - 1) * pageSize
    const total = String(await countRows({
      manager: this.db.manager(), entity: DEVICE_ENTITY, alias: DEVICE_ALIAS, where,
    }))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) return { list: [], total }
    const rows = await this.deviceRows(where, DEVICE_ORDER_BY_ID_DESC, { limit: pageSize, offset })
    return { list: await this.decorateDevices(rows, tenantId), total }
  }

  /** `GET /iot/device/get?id=`。带上分类回显与产品名，供表单/详情用。 */
  async deviceGet(id: string, tenantId: number | null = null): Promise<DeviceView | null> {
    const rows = await this.deviceRows(
      (qb) => withTenant(qb.where('CAST(d.id AS TEXT) = :id', { id }), DEVICE_ALIAS, tenantId),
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
    const entity = kind === 'product' ? PRODUCT_CATEGORY_ENTITY : DEVICE_CATEGORY_ENTITY
    const columns = [
      { select: 'CAST(c.id AS TEXT)', as: 'id' },
      { select: 'c.name', as: 'name' },
      { select: 'c.namespace', as: 'namespace' },
      { select: 'c.nodeType', as: 'node_type' },
      ...(kind === 'product' ? [{ select: 'c.sort', as: 'sort' }] : []),
    ]
    const rows = await readRows<CategoryRow>({
      manager: this.db.manager(), entity, alias: 'c', columns,
      // 全量取分类节点；层级由下面的 base_node_relation 边决定，这里不加过滤。
      // 命名空间也放到投影里筛（Kotlin `queryNodes(namespace)` 也是先取再判）。
      where: (qb) => qb,
      // 与 Kotlin `sortedNodes()` 一致：先按 sort（null 末尾），再按 id。
      order: kind === 'product'
        ? [{ column: 'c.sort', direction: 'ASC' }, { column: 'c.id', direction: 'ASC' }]
        : [{ column: 'c.id', direction: 'ASC' }],
    })
    const relations = await readRows<RelationRow>({
      manager: this.db.manager(),
      entity: 'BaseNodeRelation',
      alias: 'r',
      columns: [
        { select: 'CAST(r.fromNodeId AS TEXT)', as: 'from_node_id' },
        { select: 'CAST(r.toNodeId AS TEXT)', as: 'to_node_id' },
        { select: 'r.graphVersion', as: 'graph_version' },
      ],
      where: (qb) => qb
        .where('r.relation = :contains', { contains: 'contains' })
        .andWhere('r.graphId IS NULL'),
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
    const rows = await readRows<CategoryRow>({
      manager: this.db.manager(),
      entity: DEVICE_CATEGORY_ENTITY,
      alias: 'c',
      columns: [
        { select: 'CAST(c.id AS TEXT)', as: 'id' },
        { select: 'c.name', as: 'name' },
        { select: 'c.namespace', as: 'namespace' },
        { select: 'c.nodeType', as: 'node_type' },
      ],
      where: (qb) => qb,
      order: [{ column: 'c.id', direction: 'ASC' }],
    })
    return rows.map(categoryViewOf)
  }

  /** `GET /iot/product-category/get` / `GET /iot/device-category/get`。 */
  async categoryGet(kind: 'product' | 'device', id: string): Promise<CategoryView | null> {
    const entity = kind === 'product' ? PRODUCT_CATEGORY_ENTITY : DEVICE_CATEGORY_ENTITY
    const rows = await readRows<CategoryRow>({
      manager: this.db.manager(), entity, alias: 'c',
      columns: [
        { select: 'CAST(c.id AS TEXT)', as: 'id' },
        { select: 'c.name', as: 'name' },
        { select: 'c.namespace', as: 'namespace' },
        { select: 'c.nodeType', as: 'node_type' },
        ...(kind === 'product' ? [{ select: 'c.sort', as: 'sort' }] : []),
      ],
      where: (qb) => qb.where('CAST(c.id AS TEXT) = :id', { id }),
      order: [],
      page: { limit: 1 },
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
    const rows = await readRows<{ readonly productId: unknown; readonly updateTime: unknown }>({
      manager: this.db.manager(),
      entity: DEVICE_ENTITY,
      alias: 'd',
      columns: [
        { select: 'd.productId', as: 'productId' },
        { select: 'd.updateTime', as: 'updateTime' },
      ],
      where: (qb) => qb.where('CAST(d.id AS TEXT) = :id', { id }),
      order: [],
      page: { limit: 1 },
    })
    const row = rows[0]
    return { revision: revisionOf(row?.productId, row?.updateTime) }
  }

  // ---------------------------------------------------------------- 私有

  /** 产品查询条件 + 租户隔离；`countRows` 与 `readRows` 共用同一条 where。 */
  private productWhere(
    conditions: AssetConditions,
    tenantId: number | null,
  ): (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral> {
    const built = parameterConditions(conditions, PRODUCT_QUERY_FIELDS, null, this.dialect, '')
    return (qb) => withTenant(andCondition(qb, built), PRODUCT_ALIAS, tenantId)
  }

  /** 设备查询条件 + 租户隔离；`deviceName` / `categoryId` 两条件保持原判据。 */
  private deviceWhere(
    conditions: AssetConditions,
    tenantId: number | null,
  ): (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral> {
    const built = parameterConditions(conditions, DEVICE_QUERY_FIELDS, null, this.dialect, '')
    return (qb) => {
      const scoped = andCondition(qb, built)
      const keyword = conditions.deviceName?.[0]
      if (keyword !== undefined && keyword.length > 0) {
        scoped.andWhere('d.name LIKE :deviceName', { deviceName: `%${keyword}%` })
      }
      const categoryId = conditions.categoryId?.[0]
      if (categoryId !== undefined && categoryId.length > 0) {
        scoped.andWhere('EXISTS (SELECT 1 FROM device_category_mapping m WHERE m.device_id = d.id AND CAST(m.iot_device_category_do_id AS TEXT) = :categoryId)', { categoryId })
      }
      return withTenant(scoped, DEVICE_ALIAS, tenantId)
    }
  }

  private productRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<ProductRow[]> {
    return readRows<ProductRow>({
      manager: this.db.manager(), entity: PRODUCT_ENTITY, alias: PRODUCT_ALIAS,
      columns: PRODUCT_COLUMNS, where, order,
      ...(page === undefined ? {} : { page }),
    })
  }

  private deviceRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<DeviceRow[]> {
    return readRows<DeviceRow>({
      manager: this.db.manager(), entity: DEVICE_ENTITY, alias: DEVICE_ALIAS,
      columns: DEVICE_COLUMNS, where, order,
      ...(page === undefined ? {} : { page }),
    })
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
    const bound = deviceIds.map((id) => bindId(id) ?? id)
    // 走 QueryBuilder + 命名参数（`:...deviceIds`），两种方言同一份 SQL ——
    // `manager().query()` 的 `?` 占位符在 PostgreSQL 上不认（那是 $1 形态）。
    const rows: readonly { device_id: unknown; category_id: unknown; name: unknown }[] =
      await repoOf(this.db.manager(), DEVICE_CATEGORY_MAPPING_ENTITY)
        .createQueryBuilder('m')
        .select([])
        .addSelect('CAST(m.deviceId AS TEXT)', 'device_id')
        .addSelect('CAST(m.categoryId AS TEXT)', 'category_id')
        .leftJoin(DEVICE_CATEGORY_ENTITY, 'c', 'c.id = m.categoryId')
        .addSelect('c.name', 'name')
        .where('m.deviceId IN (:...deviceIds)', { deviceIds: bound })
        .getRawMany()
    const result = new Map<string, { readonly id: string; readonly name?: string }[]>()
    for (const row of rows) {
      const key = String(row.device_id)
      const list = result.get(key) ?? []
      list.push({
        id: String(row.category_id),
        ...optional('name', textOrUndefined(row.name)),
      })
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
    const bound = ids.map((id) => bindId(id) ?? id)
    const query = repoOf(this.db.manager(), PRODUCT_ENTITY)
      .createQueryBuilder('p')
      .select([])
      .addSelect('CAST(p.id AS TEXT)', 'id')
      .addSelect('p.name', 'name')
      .where('p.id IN (:...productIds)', { productIds: bound })
    const found: readonly { id: unknown; name: unknown }[] = await withTenant(query, PRODUCT_ALIAS, tenantId).getRawMany()
    return new Map(found.map((row) => [String(row.id), {
      id: String(row.id),
      ...optional('name', textOrUndefined(row.name)),
    }]))
  }
}

/**
 * Kotlin `TenantFilter` 的 SQL 等价物：`visitTenantId` 非空时严格
 * `tenant_id = visitTenantId`，为空时不过滤。用 `andWhere` 接在调用方已有的
 * `where` 之后（TypeORM 对首条 `andWhere` 会自动降级成 `WHERE`）。
 */
function withTenant(
  qb: SelectQueryBuilder,
  alias: string,
  tenantId: number | null | undefined,
): SelectQueryBuilder {
  if (tenantId === null || tenantId === undefined || !Number.isSafeInteger(tenantId)) return qb
  return qb.andWhere(`${alias}.tenantId = :visitTenantId`, { visitTenantId: tenantId })
}

/** `id DESC`：通用 CRUD `page` 的排序（无 `defaultOrders` 的兜底）。 */
const PRODUCT_ORDER_BY_ID_DESC: readonly Ordering[] = [{ column: 'p.id', direction: 'DESC' }]
const DEVICE_ORDER_BY_ID_DESC: readonly Ordering[] = [{ column: 'd.id', direction: 'DESC' }]

function productViewOf(row: ProductRow): ProductView {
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
    ...optional('createTime', dateTimeText(row.create_time)),
    ...optional('updateTime', dateTimeText(row.update_time)),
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
    ...optional('installDate', dateOrNull(row.install_date)),
    ...optional('productId', idOrUndefined(row.productId)),
    ...optional('nodeType', textOrUndefined(row.nodeType)),
    ...optional('namespace', textOrUndefined(row.namespace)),
    ...optional('createTime', dateTimeText(row.create_time)),
    ...optional('updateTime', dateTimeText(row.update_time)),
  }
}

/**
 * 行 → 投影输入。
 *
 * 这四个 `…Of()` 是**库形状**与**领域形状**之间的唯一转换点：投影模块只认字符串 id /
 * 数字 sort，不认识 `CAST` 出来的驱动差异（pg 交字符串、sql.js 交 number）。
 */
function categoryRowOf(row: CategoryRow): CategoryNodeRow {
  const sort = optionalInt(row.sort)
  return {
    id: String(row.id),
    ...(textOrUndefined(row.name) === undefined ? {} : { name: textOrUndefined(row.name)! }),
    ...(textOrUndefined(row.namespace) === undefined ? {} : { namespace: textOrUndefined(row.namespace)! }),
    ...(textOrUndefined(row.node_type) === undefined ? {} : { nodeType: textOrUndefined(row.node_type)! }),
    ...(sort === undefined ? {} : { sort }),
  }
}

function relationRowOf(row: RelationRow): CategoryEdgeRow {
  const version = optionalInt(row.graph_version)
  return {
    fromNodeId: String(row.from_node_id),
    toNodeId: String(row.to_node_id),
    ...(version === undefined ? {} : { graphVersion: version }),
  }
}

function categoryViewOf(row: CategoryRow): CategoryView {
  return {
    id: String(row.id),
    ...optional('name', textOrUndefined(row.name)),
    ...optional('namespace', textOrUndefined(row.namespace)),
    ...optional('nodeType', textOrUndefined(row.node_type)),
    ...optional('sort', optionalInt(row.sort)),
  }
}

/** revision = 当前产品编号 + 更新时间的文本；绑定变化后自然不同（乐观锁）。 */
function revisionOf(productId: unknown, updateTime: unknown): string {
  const product = productId === null || productId === undefined ? 'none' : String(productId)
  const time = dateTimeText(updateTime) ?? 'none'
  return `${product}@${time}`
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
// 视图字段是可选属性（exactOptionalPropertyTypes），这里归一成 undefined，
// 交给 optional() 决定省略键；不要把 DB 的 null 透进响应模型。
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
