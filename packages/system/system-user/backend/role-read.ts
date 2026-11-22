/**
 * `/system/role` 读侧：六个 `SIMPLE_LIST` 别名、`page`、`get`、
 * `POST list-by-condition`。
 *
 * 对应 Kotlin 三段实现：
 * - 通用 CRUD `PersistentCrudOperations.{simpleList,page,findById,listByCondition}`
 *   （`/system/role/{simple-list,list,list-all,list-simple,list-all-simple,list-by-condition}`、
 *   `page`、`get`）；
 * - `RoleServiceImpl.findPage(RolePageQuery)` 加 `SystemRoleController.toRolePageQuery()`；
 * - 契约 `MODEL:systemRole` 的 `fetchPaths = ['menuIds']` / `queryFields`。
 *
 * **写侧没迁**：`create` / `upsert` / `update` / `delete` / `delete-list` /
 * `export-excel` 依赖 `CrudMutationSpi` 的生命周期钩子与
 * `RoleServiceImpl.validateAndNormalize` 的业务校验（编码去空白、超管不可改不可删、
 * 已授权菜单/用户不可删），TS 侧还没有对应 SPI，模块对这些路径回 `NOT_HANDLED`
 * → 404 `请求地址不存在`。
 *
 * ## 三个坑，全部来自 182 实测（不是推理）
 *
 * ### 1. `page` 与 `list` 的条件支持**完全不对称**
 *
 * `page` 走的是**另一条实现**（`RoleServiceImpl.findPage`），只认 4 组条件：
 * `name`（`ilike`）、`code`（**`ilike`**，不是 EQ）、`status`（`Int?`）、
 * `createTime` 区间。契约 `queryFields` 里的 `dataScope` / `remark` / `sort` / `type`
 * 在 `page` 上**完全被忽略**（实测 `?dataScope=1` 仍回全部 4 行）。
 *
 * | 查询 | `/list`（`queryFields`） | `/page`（`RolePageQuery`） |
 * | --- | --- | --- |
 * | `code=super` | `[]`（EQ 精确） | `['1']`（**ilike**） |
 * | `dataScope=1` | `['1','3']` | 全 4 行（忽略） |
 * | `status=`（空串） | 全 4 行（等于没给） | 400 `请求参数 status 格式错误` |
 * | `status=0,1` | `[]`（逗号切→`0`） | 400 |
 * | `name=%` / `name=_` | 全 4 行（通配符不转义） | 全 4 行 |
 *
 * 这不是「page 少写了几行」，是两条真实现：`buildParameterCondition` 按
 * `queryFields` 拼，`findPage` 手写了四条 `where`。照抄，不要统一。
 *
 * ### 2. `page` 的排序是 `sort ASC, id ASC`
 *
 * 部门是 `id DESC`（`PersistentCrudOperations.page` 在没有 `defaultOrders` 时的兜底），
 * 角色不是：`findPage` 显式 `orderBy(table.sort.asc(), table.id.asc())`。
 * 而 `POST list-by-condition` **仍是** `id DESC`（那一条走通用实现）。
 * 三处分页/排序列各不同，只有 `simple-list` 一族**没有 ORDER BY**。
 *
 * ### 3. `menus` 的数组顺序是**物理堆顺序**
 *
 * `menus` 是 `@ManyToMany` 关联，Jimmer 用一条 `SELECT … WHERE id IN (…)` 取回，
 * **不带 `ORDER BY`**。182 上的顺序与 `system_menu` 的 `ctid` 逐行相同（三个角色
 * 11 / 204 / 37 条全部命中），也等于 PG 在 Hash Join 下的 Seq Scan 输出顺序。
 * 已排除 Java `HashMap` / `HashSet` 迭代序（按 Java8 `Long` 散列模拟不匹配）。
 *
 * 所以这里照抄：一条 `IN` 查询、**不排序**。种子灌入顺序一致时两边自然一致 ——
 * 但这是 182 的物理事实，**不是契约**。加 `ORDER BY` 会让「与 JVM 逐字节相同」
 * 在别的库上立刻不成立，而排查时第一反应会是「数据不同」。
 */

import { platformError } from '@zjarlin/platform-http/shared'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  type ConditionClause,
  type EntityConditionSpec,
  type EntityScalar,
  entityConditions,
  likeClause,
  parameterConditions,
  type ParameterConditions,
  type QueryFieldSpec,
  boolOf,
  dateTimeText,
  optional,
  optionalInt,
  optionalText,
  andCondition,
  countRows,
  EMPTY_CLAUSE,
  type Ordering,
  type ProjectionColumn,
  readRows,
} from '@zjarlin/system-api/backend'

import type { MenuCatalogDbConnection } from './contract.ts'

/** `common_status` 字典码。角色状态与菜单状态、部门状态共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * `system_role` 的投影。
 *
 * 与其它模块同一纪律：编号列 `CAST(... AS TEXT)`（`pg` 给字符串、sql.js 给 number），
 * `data_scope_dept_ids` 原样取回（PG 是 `jsonb` → 驱动交回 JS 数组；sql.js 是 TEXT
 * → 交回 JSON 字符串），解码放在 {@link deptIdsOf} 里一处。
 *
 * 不选 `updater` / `creator`：`fetchPaths` 只有 `menuIds`，`allScalarFields()`
 * 不覆盖关联，实测响应里确实没有这两个键。
 */
const ROLE_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(r.id AS TEXT)', as: 'id' },
  { select: 'r.createTime', as: 'create_time' },
  { select: 'r.updateTime', as: 'update_time' },
  { select: 'r.code', as: 'code' },
  { select: 'r.dataScope', as: 'data_scope' },
  { select: 'r.name', as: 'name' },
  { select: 'r.remark', as: 'remark' },
  { select: 'r.dataScopeDeptIds', as: 'data_scope_dept_ids' },
  { select: 'r.sort', as: 'sort' },
  { select: 'r.status', as: 'status' },
  { select: 'CAST(r.tenantId AS TEXT)', as: 'tenant_id' },
  { select: 'r.type', as: 'type' },
]

/**
 * `system_menu` 在角色行里的内联投影：`allScalarFields()` 的全部 15 个标量。
 *
 * 与菜单读侧 `MENU_COLUMNS` 的差别只有两处，**两处都是契约**：
 * - 这里**没有** `parent` / `parentId`：`fetchPaths = ['menuIds']` 只把 `menus` 关联
 *   加载成实体，没有 fetch 菜单自己的父级，于是 `parent` 键整个不出现
 *   （菜单读侧 `list` 是 `allScalarFields().add("parent")`，两者形状不同）；
 * - 列顺序按 JVM 的属性名字母序：`always_show, component, component_name, icon,
 *   keep_alive, name, path, permission, sort, status, type, visible`，
 *   前面三个是 `id / create_time / update_time`（`BaseEntity` 的）。
 */
const ROLE_MENU_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(m.id AS TEXT)', as: 'id' },
  { select: 'm.createTime', as: 'create_time' },
  { select: 'm.updateTime', as: 'update_time' },
  { select: 'm.alwaysShow', as: 'always_show' },
  { select: 'm.component', as: 'component' },
  { select: 'm.componentName', as: 'component_name' },
  { select: 'm.icon', as: 'icon' },
  { select: 'm.keepAlive', as: 'keep_alive' },
  { select: 'm.name', as: 'name' },
  { select: 'm.path', as: 'path' },
  { select: 'm.permission', as: 'permission' },
  { select: 'm.sort', as: 'sort' },
  { select: 'm.status', as: 'status' },
  { select: 'm.type', as: 'type' },
  { select: 'm.visible', as: 'visible' },
]

/**
 * 排序子句必须写表限定的**原始列名**。
 *
 * 投影里 `id` 被改成 `CAST(id AS TEXT) AS id`，`ORDER BY id` 在两种方言里都优先
 * 解析成那个文本别名，数值序会变成字典序（`'9…'` 落在 `'101…'` 后面）。
 * 同一个坑在部门、菜单、`system-foundation` 的读侧都踩过。
 */
/**
 * `role_menu_mapping` 的授权对投影。
 *
 * 两列都 `CAST(... AS TEXT)`：编号是 `bigint`，`pg` 交字符串、sql.js 交 number，
 * 而这里要拿它们当 Map 的键做集合运算 —— 不 CAST 的话同一个菜单在两种方言上
 * 会得到 `"6201"` 与 `6201` 两个键，`menus` 分组在 sql.js 上静默错位。
 */
const MAPPING_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(rm.roleId AS TEXT)', as: 'role_id' },
  { select: 'CAST(rm.menuId AS TEXT)', as: 'menu_id' },
]

const ROLE_ORDER_BY_SORT: readonly Ordering[] = [
  { column: 'r.sort', direction: 'ASC' },
  { column: 'r.id', direction: 'ASC' },
]
const ROLE_ORDER_BY_ID_DESC: readonly Ordering[] = [{ column: 'r.id', direction: 'DESC' }]

/**
 * 四张表的实体元数据名与 SQL 别名。
 *
 * 实体名是 `@zjarlin/entity-model` 里 `EntitySchema.name`（TypeORM 记的是这个名字，
 * 不是表名）—— 写表名会得到 `EntityMetadataNotFoundError`。别名与投影常量里
 * 前缀（`r.` / `m.` / `rm.` / `dd.`）必须一致，否则 TypeORM 的列名翻译找不到别名，
 * 属性名会被原样拼进 SQL，只有真库才会报 `column "roleId" does not exist`。
 */
const ROLE_ENTITY = 'SystemRole'
const ROLE_ALIAS = 'r'
const MENU_ENTITY = 'SystemMenu'
const MENU_ALIAS = 'm'
const MAPPING_ENTITY = 'RoleMenuMapping'
const MAPPING_ALIAS = 'rm'
const DICT_DATA_ENTITY = 'DictData'
const DICT_ALIAS = 'dd'

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」，见 {@link RoleReadService.findPage}。 */
const NO_LIMIT = 2147483647

interface RoleRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly code: unknown
  readonly data_scope: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly data_scope_dept_ids: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly tenant_id: unknown
  readonly type: unknown
}

interface RoleMenuRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly always_show: unknown
  readonly component: unknown
  readonly component_name: unknown
  readonly icon: unknown
  readonly keep_alive: unknown
  readonly name: unknown
  readonly path: unknown
  readonly permission: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly type: unknown
  readonly visible: unknown
}

/** 六个 `SIMPLE_LIST` 别名共用的条件：全是字符串，解析在 service 里做。 */
export type RoleConditions = ParameterConditions

/**
 * 角色行里内联的菜单条目。
 *
 * 可选属性用 `?` 而不是 `| null`：JVM 对 `null` 值是**整个键不出现**。
 * 真库实测 `component` 有 10 条为 NULL、`componentName` 有 177 条为 NULL
 * （`6201..6207` 那批），两者在响应里都是键缺失；而空串 `""` 是**键在、值空**
 * （`9000000000020` 的 `component`、`9000000000021` 的 `componentName`）。
 * 把空串当 `null` 过滤掉会让前端 `component === ''` 的分支永远走不到。
 */
export interface RoleMenuView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly alwaysShow?: boolean
  readonly component?: string
  readonly componentName?: string
  readonly icon?: string
  readonly keepAlive?: boolean
  readonly name: string
  readonly path?: string
  readonly permission?: string
  readonly sort: number
  readonly status: number
  readonly type: number
  readonly visible?: boolean
  readonly status_dictText: string
}

/**
 * 行形状（`simple-list` 一族 / `page` / `get` / `POST list-by-condition`）。
 *
 * 键序即响应里的键顺序（`JSON.stringify` 保序，对拍按字节比）：
 * `id, createTime, updateTime, code, dataScope, name, remark, [dataScopeDeptIds],
 * sort, status, tenantId, type, menus, menuIds, status_dictText`。
 *
 * `menus` / `menuIds` **恒在**（空也是 `[]`）：它们是 `fetchPaths` 里的关联与它的
 * id 视图，Jimmer 只要 fetch 过就写，不看集合是否为空 —— 真库 `id=3` 的角色一行
 * 授权都没有，响应里仍是 `"menus": [], "menuIds": []`。
 *
 * `dataScopeDeptIds` 是唯一的「有值才出现」的可空列：它是 `@Serialized Set<Long>`，
 * 4 行里只有 `155` 有值（8 个编号），其余三行是 `NULL` → 键缺失。
 */
export interface RoleView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  readonly dataScope?: number
  readonly name?: string
  readonly remark?: string
  /**
   * `@Serialized Set<Long>` → 十进制字符串数组；`NULL` 时键缺失。
   *
   * 元素可以是 `null`（Java 的 `HashSet` 允许一个 `null`，写侧 `[null]` 会原样落库）。
   */
  readonly dataScopeDeptIds?: readonly (string | null)[]
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly type?: number
  readonly menus: readonly RoleMenuView[]
  readonly menuIds: readonly string[]
  readonly status_dictText: string
}

/** `/system/role/page` 的响应：`total` 是字符串（Kotlin `PageResult.total: Long`）。 */
export interface RolePage {
  readonly list: readonly RoleView[]
  readonly total: string
}

/**
 * `/system/role/page` 的查询条件。
 *
 * 只有这四个（加两个分页参数），与 {@link RoleConditions} 的七个 `queryFields`
 * **不是一回事** —— 见文件头「坑 1」。`createTime` 的两个端点是
 * `QueryDateTimeRange.kt` 解析出来的 `LocalDateTime`，只留到秒；带小数秒的平台格式
 * 是 400（实测 `createTime=2021-01-05 17:03:48.0`）。
 */
export interface RolePageQuery {
  readonly name: string | null
  readonly code: string | null
  readonly status: number | null
  readonly createTimeStart: string | null
  readonly createTimeEnd: string | null
}

/**
 * 角色读侧。
 *
 * 所有查询都带租户过滤 `WHERE tenant_id = <visitTenantId>`：Kotlin
 * `PersistentCrudOperations` 的 `tenantCondition()` 与 `RoleServiceImpl.findPage`
 * 的 `context.visitTenantId?.let { … }` 是同一语义（`null` = 不过滤、看全部）。
 * 182 实测 `visit-tenant-id: 2001` 时三个端点都回空 —— 数据都在 2002 下。
 */
export class RoleReadService {
  constructor(private readonly db: MenuCatalogDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现。
   *
   * Kotlin `SIMPLE_LIST_PATHS` 是 `simple-list` / `list` / `list-all` /
   * `list-by-condition`(GET) / `list-simple` / `list-all-simple`，全部落到
   * `operations.simpleList(conditions)` —— 同一份实现、同一份形状。
   *
   * **没有 `ORDER BY`**（`simpleList` 的查询里只有 `where`），行序由数据库决定。
   * 182 实测六个别名逐字节相同（75639 字节，id 升序 `1,2,3,155`），但那恰好也等于
   * `sort ASC, id ASC` —— 是 `water_treatment` 的物理顺序，不是契约。
   * 不要「顺手」加排序来让它看起来一致。
   */
  async findSimpleList(
    conditions: RoleConditions = {},
    visitTenantId: number | null = null,
  ): Promise<readonly RoleView[]> {
    const built = parameterConditions(
      conditions,
      ROLE_QUERY_FIELDS,
      visitTenantId,
      this.db.dialect,
      `${ROLE_ALIAS}.tenantId`,
    )
    const rows = await this.roleRows((qb) => andCondition(qb, built))
    return this.viewsOf(rows)
  }

  /**
   * `page` —— 走 `RoleServiceImpl.findPage(RolePageQuery)`，**不是**通用分页。
   *
   * 四个分支的顺序照抄 `PersistentCrudOperations.page`（Jimmer 的 `fetchPage` 行为），
   * 换顺序就换结果：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize == -1` | 全量、`sort ASC, id ASC`，`total` = 行数 |
   * | 2 | 其余且 `pageNo <= 0` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize <= -2` | 400 `offset is too big` |
   * | 4 | `offset >= 总行数` | `{list: [], total: <真实总数>}` |
   *
   * 三支 `pageSize` 都被当「不限」，但**原因不同，两处都要照抄**：
   * `-1` 是 `RoleServiceImpl.findPage` 里显式写的 `if (query.pageSize == -1)` 短路；
   * `0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage(pageNo - 1, pageSize)` 自己的判据
   * （`limit <= 0` 就不下发 `LIMIT`）。实测三者都回全 4 行、`total = "4"`。
   * 只抄显式那一条会让 `pageSize=0` 掉进第 3 支变成 400 —— 而 JVM 回 4 行。
   * 见 {@link UNLIMITED_PAGE_SIZES}。
   *
   * 顺序的证据：`pageSize=0&pageNo=-5` 回 4 行（先命中 1），而
   * `pageSize=-2&pageNo=0` 回 `{list: [], total: "0"}` 不报错（先命中 2）、
   * `pageSize=-2&pageNo=1` 才是 400。把 `pageSize < -1` 提到 `pageNo < 1` 前面，
   * 第二行就变成 400 了。
   *
   * **唯一的偏离**是第 3 支的文案：JVM 回 `offset is too big`（Jimmer 内部守卫的英文），
   * 这里回 400 `分页范围非法`，与 `system-foundation` / `system-runtime-crud` / 部门
   * 的既有口径一致 —— 四个模块各回一种文案比偏离本身更难排查。台账已按「有意偏离」记账。
   */
  async findPage(
    pageNo: number,
    pageSize: number,
    query: RolePageQuery,
    visitTenantId: number | null = null,
  ): Promise<RolePage> {
    const built = this.pageConditions(query, visitTenantId)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.roleRows(
        (qb) => andCondition(qb, built),
        ROLE_ORDER_BY_SORT,
      )
      return { list: await this.viewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await this.roleCount(built))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      // 这一页不可能有数据，但 `total` 仍要真实：前端拿它算总页数。
      return { list: [], total }
    }
    const rows = await this.roleRows(
      (qb) => andCondition(qb, built),
      ROLE_ORDER_BY_SORT,
      { limit: pageSize, offset },
    )
    return { list: await this.viewsOf(rows), total }
  }

  /**
   * `POST /system/role/list-by-condition`。
   *
   * 走的是 `PersistentCrudOperations.listByCondition` → `buildCondition`（拿一个
   * 实体当条件），与 `page` / `simple-list` 的 `buildParameterCondition`
   * **不是同一条路径**。实测差异：
   *
   * - 字符串属性一律 `ilike '%value%'`（大小写不敏感、`%`/`_` 不转义、**不 trim**：
   *   `{"name":"管理 "}` 带尾随空格回 0 行）；
   * - 非字符串属性 `eq`；`createTime` / `updateTime` **参与过滤**（不看 `queryFields`）；
   * - `menuIds` / `menus` / `updater` / `creator` / `dataScopeDeptIds` 里只有最后一个
   *   是标量集合：`menuIds` 是 id 视图别名、`menus` 是关联集合，两者的形状仍要校验
   *   （`{"menus":{}}` / `{"menuIds":1}` 是 400），但**不参与过滤**；
   * - **`ORDER BY id DESC`**（与 `page` 的 `sort ASC, id ASC` 相反）；
   * - 空体 / 空白体 / `null` / `{}` → 无条件，回全 4 行。
   */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
    visitTenantId: number | null = null,
  ): Promise<readonly RoleView[]> {
    const built = entityConditions(condition, ROLE_ENTITY_SPEC, this.db.dialect)
    const tenant: ConditionClause = visitTenantId === null
      ? EMPTY_CLAUSE
      : {
          clause: `${ROLE_ALIAS}.tenantId = :roleTenantId`,
          params: { roleTenantId: visitTenantId },
          isEmpty: false,
        }
    const rows = await this.roleRows(
      (qb) => andCondition(andCondition(qb, built), tenant),
      ROLE_ORDER_BY_ID_DESC,
    )
    return this.viewsOf(rows)
  }

  /** `get?id=`：形状与 `list` 的行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string, visitTenantId: number | null = null): Promise<RoleView | null> {
    const rows = await this.roleRows(
      (qb) => {
        const byId = qb.where('CAST(r.id AS TEXT) = :roleId', { roleId: id })
        return visitTenantId === null
          ? byId
          : byId.andWhere('r.tenantId = :roleTenantId', { roleTenantId: visitTenantId })
      },
      [],
      { limit: 1 },
    )
    const [view] = await this.viewsOf(rows)
    return view ?? null
  }

  /**
   * `page` 的条件 SQL。
   *
   * 四组条件、四个参数，**顺序就是 `toRolePageQuery()` 的解析顺序**：
   * `createTime` → `name` → `code` → `status`。两个都非法时先出现的先报错 ——
   * 实测 `?createTime=bad&name=x&name=y` 报 `createTime`、
   * `?name=x&name=y&status=abc` 报 `name`、`?status=abc&pageNo=abc` 报 `status`。
   * 那是**路由层**的顺序（`by call.queryParameters` 逐行委托），不在这里；
   * 这里只负责「值已经解析好之后怎么拼 WHERE」。
   *
   * `name` / `code` 走 `optionalTrim()?.let`：空串与全空白等于没给
   * （实测 `?name=` / `?name=%20` 回全 4 行），但**有内容的会先 trim 再用**
   * （`?name=%20管理%20` 与 `?name=管理` 都回 `1,3`）。
   */
  private pageConditions(
    query: RolePageQuery,
    visitTenantId: number | null,
  ): ConditionClause {
    const clauses: string[] = []
    const params: Record<string, unknown> = {}
    const name = trimmedOrNull(query.name)
    if (name !== null) {
      clauses.push(likeClause(`${ROLE_ALIAS}.name`, this.db.dialect, 'pageName'))
      params.pageName = `%${name}%`
    }
    const code = trimmedOrNull(query.code)
    if (code !== null) {
      // `code` 在 `findPage` 里是 **ilike**（不是 `queryFields` 的 EQ）：
      // 实测 `?code=SUPER_ADMIN` 与 `?code=super` 都回 `['1']`。
      clauses.push(likeClause(`${ROLE_ALIAS}.code`, this.db.dialect, 'pageCode'))
      params.pageCode = `%${code}%`
    }
    if (query.status !== null) {
      clauses.push(`${ROLE_ALIAS}.status = :pageStatus`)
      params.pageStatus = query.status
    }
    // `ge` / `le`，两侧各自可选：只给起点是「>= 起点」，只给终点是「<= 终点」。
    if (query.createTimeStart !== null) {
      clauses.push(`${ROLE_ALIAS}.createTime >= :pageCreateFrom`)
      params.pageCreateFrom = query.createTimeStart
    }
    if (query.createTimeEnd !== null) {
      clauses.push(`${ROLE_ALIAS}.createTime <= :pageCreateTo`)
      params.pageCreateTo = query.createTimeEnd
    }
    if (visitTenantId !== null) {
      clauses.push(`${ROLE_ALIAS}.tenantId = :pageTenantId`)
      params.pageTenantId = visitTenantId
    }
    return { clause: clauses.join(' AND '), params, isEmpty: clauses.length === 0 }
  }

  /** 原始行 → 行形状（补 `status_dictText`、`menus`、`menuIds`）。 */
  private async viewsOf(rows: readonly RoleRow[]): Promise<readonly RoleView[]> {
    if (rows.length === 0) {
      return []
    }
    const labels = await this.statusLabels()
    const menusByRole = await this.menusOf(rows, labels)
    return rows.map((row) => roleViewOf(row, labels, menusByRole.get(String(row.id)) ?? []))
  }

  /**
   * 每个角色的菜单列表。
   *
   * **两步、两条 `IN` 查询**，顺序照抄 Jimmer 的批量关联加载：
   *
   * 1. 一条 `IN` 取回这些角色在 `role_menu_mapping` 里的全部授权对（只取两列）；
   * 2. 一条 `IN` 取回涉及到的菜单行 —— **不带 `ORDER BY`**，于是行序是
   *    `system_menu` 的物理堆顺序，与 JVM 侧 `SELECT … WHERE id IN (…)` 的
   *    输出顺序同源（见文件头「坑 3」）。
   *
   * 然后**按第 2 步返回的顺序**过滤出每个角色的子集，所以同一角色内的顺序是
   * 「堆顺序 ∩ 该角色的授权集」，**不是**授权表的插入顺序。这两者在小数据量上
   * 常常巧合相同 —— 正因如此才必须显式写成「按菜单查询顺序」，否则一旦
   * `role_menu_mapping` 的物理顺序与 `system_menu` 不同，两边就静默分叉。
   *
   * 一条 `IN` 而不是逐行查：角色页一次渲染 4 行，`common` 带 204 条授权，
   * 逐行查会变成 N+1。
   *
   * 孤儿授权行（指向不存在的菜单）自然消失：`IN` 查询取不回它们，而
   * `role_menu_mapping` 是 FAKE 外键（Kotlin `@JoinTable` 不带约束）。
   */
  private async menusOf(
    rows: readonly RoleRow[],
    labels: ReadonlyMap<string, string>,
  ): Promise<ReadonlyMap<string, readonly RoleMenuView[]>> {
    const roleIds = rows.map((row) => String(row.id))
    const mappings = await this.mappingRows(
      (qb) => qb.where(`${MAPPING_ALIAS}.roleId IN (:...roleIds)`, { roleIds }),
    )
    if (mappings.length === 0) {
      return new Map()
    }
    const grantedBy = new Map<string, Set<string>>()
    for (const mapping of mappings) {
      const roleId = String(mapping.role_id)
      const granted = grantedBy.get(roleId)
      if (granted === undefined) {
        grantedBy.set(roleId, new Set([String(mapping.menu_id)]))
      } else {
        granted.add(String(mapping.menu_id))
      }
    }
    const menuIds = [...new Set(mappings.map((mapping) => String(mapping.menu_id)))]
    const menus = await this.menuRows(
      (qb) => qb.where(`${MENU_ALIAS}.id IN (:...menuIds)`, { menuIds }),
    )
    const ordered = menus.map((menu) => roleMenuViewOf(menu, labels))
    const grouped = new Map<string, readonly RoleMenuView[]>()
    for (const [roleId, granted] of grantedBy) {
      grouped.set(roleId, ordered.filter((menu) => granted.has(menu.id)))
    }
    return grouped
  }

  /**
   * `common_status` 的 `value → label`。
   *
   * 查 `system_dict_data` 的真实行而不是写死 `{0: 关闭, 1: 开启}`：用户可以在字典
   * 管理页改这两条文案，写死会让「改了字典但角色标签没变」。菜单与部门读侧同一份判据。
   *
   * 同一份字典也翻菜单的 `status`：`menus` 里的 `status_dictText` 与角色自己的
   * 是同一个 `common_status`，所以只查一次、两处共用。
   */
  private async statusLabels(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.dictionaryRows(
      [
        { select: `${DICT_ALIAS}.value`, as: 'value' },
        { select: `${DICT_ALIAS}.label`, as: 'label' },
      ],
      (qb) => qb
        .where(`${DICT_ALIAS}.dictType = :statusDict`, { statusDict: COMMON_STATUS_DICT })
        // `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，与
        // 部门读侧同一写法；字典表取值只有 0/1，两种判据结果相同。
        .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 }),
    )
    return new Map(rows.map((row) => [String(row.value), String(row.label)]))
  }

  /**
   * 角色行的唯一读入口。
   *
   * **所有角色读都从这里出**：投影、条件、排序、分页只有这一份实现，于是
   * 「`COUNT(*)` 与列表用了不同的 WHERE」「某个端点忘了 CAST id」这类缺陷
   * 在结构上不可能发生 —— 它们以前是六条各自拼 SQL 的语句。
   */
  private roleRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<RoleRow[]> {
    return readRows<RoleRow>({
      manager: this.db.manager(),
      entity: ROLE_ENTITY,
      alias: ROLE_ALIAS,
      columns: ROLE_COLUMNS,
      where,
      order,
      ...(page === undefined ? {} : { page }),
    })
  }

  /** 与 {@link roleRows} **同一份 WHERE** 的计数（这是 `findPage` 的 `total` 口径）。 */
  private roleCount(built: ConditionClause): Promise<number> {
    return countRows({
      manager: this.db.manager(),
      entity: ROLE_ENTITY,
      alias: ROLE_ALIAS,
      where: (qb) => andCondition(qb, built),
    })
  }

  /** `role_menu_mapping` 的两列投影（授权对）。 */
  private mappingRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
  ): Promise<{ role_id: unknown; menu_id: unknown }[]> {
    return readRows<{ role_id: unknown; menu_id: unknown }>({
      manager: this.db.manager(),
      entity: MAPPING_ENTITY,
      alias: MAPPING_ALIAS,
      columns: MAPPING_COLUMNS,
      where,
    })
  }

  /** 角色行里内联的菜单：投影固定为 {@link ROLE_MENU_COLUMNS}，**不排序**（见文件头「坑 3」）。 */
  private menuRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
  ): Promise<RoleMenuRow[]> {
    return readRows<RoleMenuRow>({
      manager: this.db.manager(),
      entity: MENU_ENTITY,
      alias: MENU_ALIAS,
      columns: ROLE_MENU_COLUMNS,
      where,
    })
  }

  /** 字典表的小读：投影 + 条件，无排序无分页。 */
  private dictionaryRows(
    columns: readonly ProjectionColumn[],
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
  ): Promise<{ value: unknown; label: unknown }[]> {
    return readRows<{ value: unknown; label: unknown }>({
      manager: this.db.manager(),
      entity: DICT_DATA_ENTITY,
      alias: DICT_ALIAS,
      columns,
      where,
    })
  }
}

/**
 * Jimmer 把这三个 `pageSize` 都当「不限」：`-1` 是平台约定（部门/字典/参数都用它），
 * `0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage` 自己的判据（`limit <= 0` 不下发 `LIMIT`）。
 *
 * 实测角色三个都回全 4 行，`total` 是 `"4"`、`pageNo` 被完全无视（含 `pageNo=0`/负数）。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** `optionalTrim()?.let`：`null`、空串、全空白都是「没给」。 */
function trimmedOrNull(value: string | null): string | null {
  if (value === null) {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

/**
 * 一行 `system_role` → 响应里的角色对象。
 *
 * 键序见 {@link RoleView}：`menus` / `menuIds` 夹在 `type` 与 `status_dictText` 之间
 * （Jimmer 按「全标量 → 关联 → `<name>Id` 视图 → 字典翻译」写，`menus` 是关联、
 * `menuIds` 是它的 id 视图，字典翻译最后补）。
 */
function roleViewOf(
  row: RoleRow,
  labels: ReadonlyMap<string, string>,
  menus: readonly RoleMenuView[],
): RoleView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    code: String(row.code),
    ...optional('dataScope', optionalInt(row.data_scope)),
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('dataScopeDeptIds', deptIdsOf(row.data_scope_dept_ids)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenant_id)),
    ...optional('type', optionalInt(row.type)),
    menus,
    menuIds: menus.map((menu) => menu.id),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * 一行 `system_menu` → 角色行里的内联菜单对象。
 *
 * 键序照抄 JVM：`id, createTime, updateTime, alwaysShow, component, componentName,
 * icon, keepAlive, name, path, permission, sort, status, type, visible, status_dictText`。
 *
 * `null` 即缺键、空串保留 —— 两条都是实测结论（见 {@link RoleMenuView}）。
 */
function roleMenuViewOf(row: RoleMenuRow, labels: ReadonlyMap<string, string>): RoleMenuView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('alwaysShow', optionalBool(row.always_show)),
    ...optional('component', optionalText(row.component)),
    ...optional('componentName', optionalText(row.component_name)),
    ...optional('icon', optionalText(row.icon)),
    ...optional('keepAlive', optionalBool(row.keep_alive)),
    name: String(row.name),
    ...optional('path', optionalText(row.path)),
    ...optional('permission', optionalText(row.permission)),
    sort: Number(row.sort),
    status,
    type: Number(row.type),
    ...optional('visible', optionalBool(row.visible)),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * `data_scope_dept_ids` → 十进制字符串数组；`NULL` → `undefined`（键缺失）。
 *
 * 两种方言交回的形状不同：PostgreSQL 的 `jsonb` 被驱动解析成 JS 数组
 * （元素是 number），sql.js 把列存成 TEXT、交回 `"[112,100]"` 这样的字符串。
 * 两条都要走。
 *
 * 元素为什么是**字符串**：`Set<Long>` 是 `Long` 集合，前端拿它跟部门树的
 * `node-key`（字符串）直接比，回 number 会让 `112 === '112'` 为假 ——
 * `el-tree` 的 `setCheckedKeys` 于是静默地勾不上。
 *
 * ## 元素可以是 `null`
 *
 * `HashSet<Long>` 允许一个 `null`：写侧收到 `dataScopeDeptIds: [null]` 时
 * Jackson 会把它收进集合、Jimmer 原样落库成 `[null]`（实测 `wp50-B`）。
 * 读回时 JVM 回的是 `[null]` —— **不是** `["null"]`，所以这里不能用
 * `String(element)`（那会把 `null` 变成字符串 `"null"`，前端就会去勾一个
 * id 叫 `null` 的节点）。
 *
 * 解析失败不做容错：真库这一列是 `jsonb`（PG 侧不可能有坏值），sql.js 只有夹具
 * 会造这一列，坏值应该让测试炸而不是静默回空数组（那种「静默回空」会让
 * 「数据权限全丢」看起来像「这个角色确实没有数据权限」）。
 */
function deptIdsOf(value: unknown): readonly (string | null)[] | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const raw = typeof value === 'string'
    ? JSON.parse(value) as unknown
    : value
  if (!Array.isArray(raw)) {
    return undefined
  }
  // `null` 元素保持 `null`（见上），其余走 `String` —— PG 驱动交回 number，
  // sql.js 的 TEXT 列交回 number 或 string，两种都归一到十进制字符串。
  return raw.map((element) => (element === null ? null : String(element)))
}

/** 三态布尔：`null` 即缺键，其余按方言差异归一（PG 给 boolean，sql.js 给 0/1）。 */
function optionalBool(value: unknown): boolean | undefined {
  return value === null || value === undefined ? undefined : boolOf(value)
}

/**
 * `queryFields` 声明的七个条件（`page` / 六个别名共用）。
 *
 * 运算符与顺序都来自契约 `MODEL:systemRole`，**顺序即错误优先级**：
 * `code` → `dataScope` → `name` → `remark` → `sort` → `status` → `type`。
 * 实测 `?status=abc&sort=abc` 回 `请求参数 sort 格式错误`（`sort` 在前），
 * 而 `?status=0,1&sort=abc` 也报 `sort`（`status` 那一段被逗号切成 `0`，是合法值）。
 *
 * 与部门的两处结构差异，都来自契约而不是风格：
 * - 角色的 7 条**全是标量**：没有 `leafFlag` 这种布尔、没有 id 视图别名；
 * - `code` 是 **EQ**（`?code=super` 回 0 行），而 `page` 上同一个 `code` 是 ilike。
 */
const ROLE_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'code', column: 'r.code', kind: 'text', errorName: 'code' },
  { parameter: 'dataScope', column: 'r.dataScope', kind: 'int', errorName: 'dataScope' },
  // `like` 而不是 `text`：`name` 是 LIKE(ANYWHERE)，`?name=管理` 回 2 行。
  { parameter: 'name', column: 'r.name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', column: 'r.remark', kind: 'text', errorName: 'remark' },
  { parameter: 'sort', column: 'r.sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', column: 'r.status', kind: 'int', errorName: 'status' },
  { parameter: 'type', column: 'r.type', kind: 'int', errorName: 'type' },
]

/**
 * `buildCondition` 会真正参与过滤的标量属性 —— 也就是
 * `supportsEntityCondition()`（`!isTransient && !isFormula && !isView &&
 * !category.isList && !isAssociation`）之后剩下的那批。
 *
 * 由 `SystemRole` 的列集合与实测交叉确认：
 * - `dataScopeDeptIds` 是 `@Serialized Set<Long>`，`category` 是标量（`Serialized`
 *   不改 category）→ **参与过滤**，判据是集合相等（见 `legacy-conditions.ts`
 *   的 `canonicalLongSet`）；
 * - `menus`（`@ManyToMany`）与 `menuIds`（id 视图别名）**不参与**，但形状仍要校验；
 * - `updater` / `creator` 是 `BaseAudit` 的关联 → 不参与，形状仍要校验。
 */
const ENTITY_SCALARS: Readonly<Record<string, EntityScalar>> = {
  code: { column: 'r.code', kind: 'text' },
  createTime: { column: 'r.createTime', kind: 'datetime' },
  dataScope: { column: 'r.dataScope', kind: 'int' },
  dataScopeDeptIds: { column: 'r.dataScopeDeptIds', kind: 'longset' },
  id: { column: 'r.id', kind: 'long' },
  name: { column: 'r.name', kind: 'text' },
  remark: { column: 'r.remark', kind: 'text' },
  sort: { column: 'r.sort', kind: 'int' },
  status: { column: 'r.status', kind: 'int' },
  tenantId: { column: 'r.tenantId', kind: 'long' },
  type: { column: 'r.type', kind: 'int' },
  updateTime: { column: 'r.updateTime', kind: 'datetime' },
}

/** 角色这张表的完整 `buildCondition` 判据表。 */
const ROLE_ENTITY_SPEC: EntityConditionSpec = {
  scalars: ENTITY_SCALARS,
  ignored: {
    // id 视图别名：Jackson 读成 id-only 关联，`supportsEntityCondition()` 跳过它。
    // 形状仍要校验 —— `{"menuIds":1}` 是 400、`{"menuIds":[{}]}` 也是 400。
    menuIds: 'longlist',
    // `@ManyToMany`：合法形状是数组（元素对象或 null），但不过滤。
    menus: 'associationlist',
    updater: 'association',
    creator: 'association',
  },
}
