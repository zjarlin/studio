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

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { trimmedOrNull as trimmedOrNullOf } from '@zjarlin/scalar-kit/shared'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/tgm-ext/backend'
import {
  type EntityFilterSpec,
  type EntityFilterScalar,
  entityFilters,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
  boolOf,
  dateTimeText,
  optional,
  optionalInt,
  optionalText,
} from '@zjarlin/system-api/backend'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'

/** `common_status` 字典码。角色状态与菜单状态、部门状态共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * `system_role` 的读侧**模型属性名**投影。
 *
 * 写属性名（驼峰）而不是列名：列名由命名策略给，功能包不复制一份命名规则
 * （`tgm-ext/backend/filter.ts` 文件头）。编号列也不再手写 `CAST`：描述符把
 * `id` / `tenantId` 声明成 `bigint`，`db.queries()` 会自动投影成
 * `cast(… as text)`（见 `tgm-ext/backend/text.ts`）—— 裸投影在 `pg` 上会把 19 位
 * 编号舍成 `...000`，两种方言因此在 SQL 侧就给出同一份精确原文。
 *
 * `dataScopeDeptIds` 原样取回（PG 是 `jsonb` → 驱动交回 JS 数组；sql.js 是 TEXT
 * → 交回 JSON 字符串），解码放在 {@link deptIdsOf} 里一处。
 *
 * 不选 `updater` / `creator`：`fetchPaths` 只有 `menuIds`，`allScalarFields()`
 * 不覆盖关联，实测响应里确实没有这两个键。
 */
const ROLE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'code', 'dataScope', 'name', 'remark',
  'dataScopeDeptIds', 'sort', 'status', 'tenantId', 'type',
]

/**
 * `system_menu` 在角色行里的内联投影：`allScalarFields()` 的全部 13 个标量。
 *
 * 与菜单读侧 `MENU_PROPERTIES` 的差别只有两处，**两处都是契约**：
 * - 这里**没有** `parent` / `parentId`：`fetchPaths = ['menuIds']` 只把 `menus` 关联
 *   加载成实体，没有 fetch 菜单自己的父级，于是 `parent` 键整个不出现
 *   （菜单读侧 `list` 是 `allScalarFields().add("parent")`，两者形状不同）；
 * - 属性顺序按 JVM 的字母序：`component, componentName, icon,
 *   keepAlive, name, path, permission, sort, type, visible`，
 *   前面三个是 `id / createTime / updateTime`（`BaseEntity` 的）。
 *
 * `status` 已随列删除（迁移 `20261124.120000`）、`alwaysShow` 随列删除
 * （`20261217.100000`），所以 15 变 13；菜单也不再需要字典翻译，`menus` 里只剩标量。
 */
const ROLE_MENU_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'component', 'componentName',
  'icon', 'keepAlive', 'name', 'path', 'permission', 'sort', 'type', 'visible',
]

/**
 * `role_menu_mapping` 的授权对。
 *
 * 两列都是 `bigint` → 端口自动 `cast(… as text)`。这里必须拿到精确字符串：
 * 它要当 Map 的键做集合运算 —— 不转文本的话同一个菜单在两种方言上会得到
 * `"6201"` 与 `6201` 两个键，`menus` 分组在 sql.js 上静默错位。
 */
const MAPPING_PROPERTIES: readonly string[] = ['roleId', 'menuId']

/**
 * 排序写**模型属性名**。
 *
 * 迁移前这里必须写 `r.id` 这种表限定的原始列名，因为投影把 `id` 别名成了文本列，
 * `ORDER BY id` 在两种方言里都优先解析成输出别名（数值序变字典序）。现在端口走
 * `ExpressionOrder(table.id, …)`，别名不参与解析，所以那个坑在结构上消失了。
 */
const ROLE_ORDER_BY_SORT: readonly QueryOrder[] = [
  { property: 'sort', direction: 'asc' },
  { property: 'id', direction: 'asc' },
]
const ROLE_ORDER_BY_ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/**
 * 三张表的**模型名**（`db.queries()` / `db.selects()` 的口径，不是表名）。
 *
 * 用模型名而不是 import 那几个实体常量：本包只依赖 `tgm-ext` 的端口
 * 形状，实体注册是宿主的责任（`registerGrmModels()` 从 `SYSTEM_ENTITIES` 建模型）。
 * 名字打错会在第一次查询时报 `tgm-ext: 没有名为 "X" 的模型` 并列出已注册清单 ——
 * 可诊断的失败，比手写 SQL 里拼错列名（静默返回 `undefined`）好得多。
 */
const ROLE_MODEL = 'SystemRole'
const MENU_MODEL = 'SystemMenu'
const MAPPING_MODEL = 'RoleMenuMapping'
const DICT_DATA_MODEL = 'DictData'

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」，见 {@link RoleReadService.findPage}。 */
const NO_LIMIT = 2147483647

/** 一行 `system_role`（`db.queries()` 的返回形状：属性名，不是列名）。 */
export interface RoleRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly code: unknown
  readonly dataScope: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly dataScopeDeptIds: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly tenantId: unknown
  readonly type: unknown
}

/** 一行内联的 `system_menu`（同上，属性名）。 */
interface RoleMenuRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly component: unknown
  readonly componentName: unknown
  readonly icon: unknown
  readonly keepAlive: unknown
  readonly name: unknown
  readonly path: unknown
  readonly permission: unknown
  readonly sort: unknown
  readonly type: unknown
  readonly visible: unknown
}

/** `role_menu_mapping` 的一行授权对（属性名）。 */
interface MappingRow {
  readonly roleId: unknown
  readonly menuId: unknown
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
  readonly component?: string
  readonly componentName?: string
  readonly icon?: string
  readonly keepAlive?: boolean
  readonly name: string
  readonly path?: string
  readonly permission?: string
  readonly sort: number
  readonly type: number
  readonly visible?: boolean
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
  /**
   * 字典翻译。**字典查不到时整个键缺席**（不是 `""`）。
   *
   * 这一条与部门/岗位/用户读侧同一口径，实测两次（JVM `:48095`，`tenant-id: 2002`）：
   *
   * | 端点 | `status` | `status_dictText` |
   * | --- | --- | --- |
   * | `/system/role/page`（库里 `status=9` 那一行） | `9` | **键不存在** |
   * | `/system/dept/page`（探针插 `status=9` / `7` 两行） | `9` / `7` | **键不存在** |
   *
   * 依据是 Kotlin 侧 `DictionaryTranslationEngine` 的写法：它往 DTO 上 `set` 的那个
   * 属性是**可空**的，字典里没有对应项时 `set(null)` 之后 Jackson 的
   * `NON_NULL` 策略把整个键省掉。写成 `?? ''` 会让前端拿到一个「有键、值是空串」的
   * 行 —— `status_dictText === undefined` 与 `=== ''` 在那边的分支不同（前者会退回
   * 显示原始 `status`，后者显示空白）。
   *
   * 而**写侧**（`modifiedEntity`）的那一份是 `?? ''`，两处刻意不同
   * （见 `role-write.ts` 与 `dept-write-view.ts` 的对照表）—— 不要把这一条搬过去。
   */
  readonly status_dictText?: string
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
/**
 * 角色读侧需要的连接面。
 *
 * 收窄到 `queries` + `selects` 两项：读侧只有「谓词读」与「按描述符读边表」，
 * 没有事务、没有写入、没有模型注册。名单是**枚举**的，所以 `Db` 上多一个入口时
 * 这里不会自动获得它（与 `system-post` 的 `PostDbConnection`、部门读侧的
 * `DeptReadDbConnection` 同一手法）。
 *
 * `selects` 是必要的：`role_menu_mapping` 是复合主键表，建不出 ts-grm 模型
 * （`modelOfDescriptor()` 显式拒绝），而 `menus` 关联要从它取授权对。
 */
export type RoleReadDbConnection = Pick<Db, 'queries' | 'selects'>

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const ROLE_READ_SERVICE: ServiceToken<RoleReadService> =
  Symbol.for('zjarlin.system-user.role-read') as ServiceToken<RoleReadService>

@Single(ROLE_READ_SERVICE)
export class RoleReadService {
  constructor(@inject(GRM_DB) private readonly db: RoleReadDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现。
   *
   * Kotlin `SIMPLE_LIST_PATHS` 是 `simple-list` / `list` / `list-all` /
   * `list-by-condition`(GET) / `list-simple` / `list-all-simple`，全部落到
   * `operations.simpleList(conditions)` —— 同一份实现、同一份形状。
   *
   * **没有 `ORDER BY`**（`simpleList` 的查询里只有 `where`），行序由数据库决定。
   * 182 实测六个别名逐字节相同（75639 字节，id 升序 `1,2,3,155`），但那恰好也等于
   * `sort ASC, id ASC` —— 是当时真库的物理顺序，不是契约。
   * 不要「顺手」加排序来让它看起来一致。
   */
  async findSimpleList(
    conditions: RoleConditions = {},
    visitTenantId: string | null = null,
  ): Promise<readonly RoleView[]> {
    const filters = withTenant(parameterFilters(conditions, ROLE_QUERY_FIELDS), visitTenantId)
    const rows = await this.roleRows(filters)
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
    visitTenantId: string | null = null,
  ): Promise<RolePage> {
    const filters = this.pageFilters(query, visitTenantId)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.roleRows(filters, ROLE_ORDER_BY_SORT)
      return { list: await this.viewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await this.roleCount(filters))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      // 这一页不可能有数据，但 `total` 仍要真实：前端拿它算总页数。
      return { list: [], total }
    }
    const rows = await this.roleRows(filters, ROLE_ORDER_BY_SORT, { limit: pageSize, offset })
    return { list: await this.viewsOf(rows), total }
  }

  /**
   * Excel 导出的行来源：`operations.page(1, -1, conditions)` 的翻译。
   *
   * ## 与 `findPage` **不是同一条**查询（照抄 Kotlin，不要合并）
   *
   * `SystemRoleExcelExportImpl.load` 调的是 `query.page(1, -1, conditions)` ——
   * 那是**通用** `PersistentCrudOperations.page`，不是 `RoleServiceImpl.findPage`。
   * 两者的差别是全套的：
   *
   * | | 导出（通用 page） | `/page`（findPage） |
   * | --- | --- | --- |
   * | 条件 | 契约 `queryFields` 的 **7** 个 | 手写 **4** 组（`name`/`code`/`status`/`createTime`） |
   * | `code` | **EQ**（`?code=super` 0 行） | ilike（`?code=super` 1 行） |
   * | 排序 | **`id DESC`**（无 `defaultOrders` 的兜底） | `sort ASC, id ASC` |
   *
   * 实测（`wt_user_probe`）：导出全部 4 行是 `id DESC → 155,3,2,1`；同一批数据在
   * `/page?pageSize=-1` 上是 `1,2,3,155`。把两条合成一条会让「导出与列表顺序
   * 不同」这条 JVM 事实消失，而前端从没依赖过一致 —— 迁移判据是同结果，不是更整齐。
   *
   * ## 导出行的**形状**是「宽行」，不是 {@link RoleView}
   *
   * 自定义导出的投影（`SystemRoleExcelExportImpl.toExportRow`）只读 6 个标量，
   * 不碰 `menus` / `menuIds` / `status_dictText`。所以这里刻意**不走**
   * `viewsOf()`（那会为每行多跑两条菜单查询与一条字典查询，导出 1000 行就是 3000 条）。
   * 返回原始行，由服务层的 `projectRow` 取值 —— 与 Kotlin 的
   * `rows.map { it.toExportRow(...) }` 同一条路径。
   *
   * 字典 label 由服务层查（`status_dictText` 在那里不存在：投影读的是原始 `status`）。
   */
  async findExportRows(
    conditions: RoleConditions = {},
    visitTenantId: string | null = null,
  ): Promise<readonly RoleRow[]> {
    const filters = withTenant(parameterFilters(conditions, ROLE_QUERY_FIELDS), visitTenantId)
    return await this.roleRows(filters, ROLE_ORDER_BY_ID_DESC)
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
    visitTenantId: string | null = null,
  ): Promise<readonly RoleView[]> {
    const filters = withTenant(entityFilters(condition, ROLE_ENTITY_SPEC), visitTenantId)
    const rows = await this.roleRows(filters, ROLE_ORDER_BY_ID_DESC)
    return this.viewsOf(rows)
  }

  /** `get?id=`：形状与 `list` 的行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string, visitTenantId: string | null = null): Promise<RoleView | null> {
    const rows = await this.roleRows(
      withTenant([{ kind: 'equals', property: 'id', value: id }], visitTenantId),
      [],
      { limit: 1 },
    )
    const [view] = await this.viewsOf(rows)
    return view ?? null
  }

  /**
   * `page` 的判据。
   *
   * 四组条件，**顺序就是 `toRolePageQuery()` 的解析顺序**：
   * `createTime` → `name` → `code` → `status`。两个都非法时先出现的先报错 ——
   * 实测 `?createTime=bad&name=x&name=y` 报 `createTime`、
   * `?name=x&name=y&status=abc` 报 `name`、`?status=abc&pageNo=abc` 报 `status`。
   * 那是**路由层**的顺序（`by call.queryParameters` 逐行委托），不在这里；
   * 这里只负责「值已经解析好之后怎么表达 WHERE」。
   *
   * `name` / `code` 走 `optionalTrim()?.let`：空串与全空白等于没给
   * （实测 `?name=` / `?name=%20` 回全 4 行），但**有内容的会先 trim 再用**
   * （`?name=%20管理%20` 与 `?name=管理` 都回 `1,3`）。
   *
   * `code` 在 `findPage` 里是 **ilike**（不是 `queryFields` 的 EQ）：
   * 实测 `?code=SUPER_ADMIN` 与 `?code=super` 都回 `['1']`。
   *
   * `createTime` 是**闭区间**、两侧各自可选：只给起点是「>= 起点」，只给终点是
   * 「<= 终点」。用 `gte` / `lte` 两条判据而不是让这里拼谓词：`tgm-ext` 的文件头
   * 把「怎么拼谓词」收在那一处，功能包只写属性名与判据。
   */
  private pageFilters(
    query: RolePageQuery,
    visitTenantId: string | null,
  ): readonly FieldFilter[] {
    const filters: FieldFilter[] = []
    const name = trimmedOrNull(query.name)
    if (name !== null) {
      filters.push({ kind: 'contains', property: 'name', value: name })
    }
    const code = trimmedOrNull(query.code)
    if (code !== null) {
      filters.push({ kind: 'contains', property: 'code', value: code })
    }
    if (query.status !== null) {
      filters.push({ kind: 'equals', property: 'status', value: query.status })
    }
    if (query.createTimeStart !== null) {
      filters.push({ kind: 'gte', property: 'createTime', value: query.createTimeStart })
    }
    if (query.createTimeEnd !== null) {
      filters.push({ kind: 'lte', property: 'createTime', value: query.createTimeEnd })
    }
    return withTenant(filters, visitTenantId)
  }

  /** 原始行 → 行形状（补 `status_dictText`、`menus`、`menuIds`）。 */
  private async viewsOf(rows: readonly RoleRow[]): Promise<readonly RoleView[]> {
    if (rows.length === 0) {
      return []
    }
    const labels = await this.statusLabels()
    const menusByRole = await this.menusOf(rows)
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
  ): Promise<ReadonlyMap<string, readonly RoleMenuView[]>> {
    const roleIds = rows.map((row) => String(row.id))
    // 第一步走 `selects()`：`role_menu_mapping` 是复合主键表，建不出 ts-grm 模型
    // （`modelOfDescriptor()` 显式拒绝）。端口按描述符取表名与列名，`roleId` /
    // `menuId` 两个编号列自动 `cast(… as text)`，于是两条方言给同一份精确字符串。
    const mappings = await this.db
      .selects<MappingRow>(MAPPING_MODEL, MAPPING_PROPERTIES)
      .whereIn('roleId', roleIds)
    if (mappings.length === 0) {
      return new Map()
    }
    const grantedBy = new Map<string, Set<string>>()
    for (const mapping of mappings) {
      const roleId = String(mapping.roleId)
      const granted = grantedBy.get(roleId)
      if (granted === undefined) {
        grantedBy.set(roleId, new Set([String(mapping.menuId)]))
      } else {
        granted.add(String(mapping.menuId))
      }
    }
    const menuIds = [...new Set(mappings.map((mapping) => String(mapping.menuId)))]
    const menus = await this.menuRows([{ kind: 'oneOf', property: 'id', value: menuIds }])
    const ordered = menus.map((menu) => roleMenuViewOf(menu))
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
   * 管理页改这两条文案，写死会让「改了字典但角色标签没变」。部门读侧同一份判据。
   *
   * 只翻**角色自己**的 `status`：菜单侧已无 `status` 列（迁移 `20261124.120000`），
   * `menus` 数组里不再有 `status_dictText`。
   */
  private async statusLabels(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.db
      .queries<{ readonly value: unknown; readonly label: unknown }>(
        DICT_DATA_MODEL,
        ['value', 'label'],
      )
      .list({
        filters: [
          { kind: 'equals', property: 'dictType', value: COMMON_STATUS_DICT },
          // `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，与
          // 部门读侧同一写法；字典表取值只有 0/1，两种判据结果相同。
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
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
    filters: readonly FieldFilter[],
    orders: readonly QueryOrder[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<RoleRow[]> {
    const port = this.rolePort()
    if (page === undefined) {
      return port.list({ filters, orders })
    }
    return port.range({ filters, orders, limit: page.limit, offset: page.offset ?? 0 })
  }

  /** 与 {@link roleRows} **同一份 WHERE** 的计数（这是 `findPage` 的 `total` 口径）。 */
  private roleCount(filters: readonly FieldFilter[]): Promise<number> {
    return this.rolePort().count({ filters })
  }

  /** 角色行的唯一投影入口：属性清单只有这一份。 */
  private rolePort(): QueryPort<RoleRow> {
    return this.db.queries<RoleRow>(ROLE_MODEL, ROLE_PROPERTIES)
  }

  /**
   * 角色行里内联的菜单：投影固定为 {@link ROLE_MENU_PROPERTIES}，**不排序**
   * （见文件头「坑 3」）。
   */
  private menuRows(filters: readonly FieldFilter[]): Promise<RoleMenuRow[]> {
    return this.db.queries<RoleMenuRow>(MENU_MODEL, ROLE_MENU_PROPERTIES).list({ filters })
  }
}

/**
 * 追加租户判据。
 *
 * 用 `equals` + **十进制字符串**值：`tenant_id` 是 `bigint`，走 `Number` 中转
 * 会在 19 位编号上丢失精度；端口把字符串按列类型绑定，两种方言都精确。
 * `null` 表示「不过滤、看全部」。
 */
function withTenant(
  filters: readonly FieldFilter[],
  visitTenantId: string | null,
): readonly FieldFilter[] {
  return visitTenantId === null
    ? filters
    : [...filters, { kind: 'equals', property: 'tenantId', value: visitTenantId }]
}

/**
 * Jimmer 把这三个 `pageSize` 都当「不限」：`-1` 是平台约定（部门/字典/参数都用它），
 * `0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage` 自己的判据（`limit <= 0` 不下发 `LIMIT`）。
 *
 * 实测角色三个都回全 4 行，`total` 是 `"4"`、`pageNo` 被完全无视（含 `pageNo=0`/负数）。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** `optionalTrim()?.let`：`null`、空串、全空白都是「没给」（实现见 `@zjarlin/scalar-kit`）。 */
const trimmedOrNull = trimmedOrNullOf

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
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    code: String(row.code),
    ...optional('dataScope', optionalInt(row.dataScope)),
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('dataScopeDeptIds', deptIdsOf(row.dataScopeDeptIds)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('type', optionalInt(row.type)),
    menus,
    menuIds: menus.map((menu) => menu.id),
    // 查不到就**整键缺席**（`optional` 在值 `undefined` 时不写这个键），理由见
    // `RoleView.status_dictText`。写成 `?? ''` 会让 `status=9` 那行多出一个空串键。
    ...optional('status_dictText', labels.get(String(status))),
  }
}

/**
 * 一行 `system_menu` → 角色行里的内联菜单对象。
 *
 * 键序照抄 JVM 的字母序：`id, createTime, updateTime, component,
 * componentName, icon, keepAlive, name, path, permission, sort, type, visible`。
 * 末尾曾经还有 `status` / `status_dictText`，两者随列一起删除
 * （迁移 `20261124.120000`）。
 *
 * `null` 即缺键、空串保留 —— 两条都是实测结论（见 {@link RoleMenuView}）。
 */
function roleMenuViewOf(row: RoleMenuRow): RoleMenuView {
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('component', optionalText(row.component)),
    ...optional('componentName', optionalText(row.componentName)),
    ...optional('icon', optionalText(row.icon)),
    ...optional('keepAlive', optionalBool(row.keepAlive)),
    name: String(row.name),
    ...optional('path', optionalText(row.path)),
    ...optional('permission', optionalText(row.permission)),
    sort: Number(row.sort),
    type: Number(row.type),
    ...optional('visible', optionalBool(row.visible)),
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
const ROLE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'code', property: 'code', kind: 'text', errorName: 'code' },
  { parameter: 'dataScope', property: 'dataScope', kind: 'int', errorName: 'dataScope' },
  // `like` 而不是 `text`：`name` 是 LIKE(ANYWHERE)，`?name=管理` 回 2 行。
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'sort', property: 'sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
  { parameter: 'type', property: 'type', kind: 'int', errorName: 'type' },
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
const ROLE_ENTITY_SCALARS: Readonly<Record<string, EntityFilterScalar>> = {
  code: { property: 'code', kind: 'text' },
  createTime: { property: 'createTime', kind: 'datetime' },
  dataScope: { property: 'dataScope', kind: 'int' },
  dataScopeDeptIds: { property: 'dataScopeDeptIds', kind: 'longset' },
  id: { property: 'id', kind: 'long' },
  name: { property: 'name', kind: 'text' },
  remark: { property: 'remark', kind: 'text' },
  sort: { property: 'sort', kind: 'int' },
  status: { property: 'status', kind: 'int' },
  tenantId: { property: 'tenantId', kind: 'long' },
  type: { property: 'type', kind: 'int' },
  updateTime: { property: 'updateTime', kind: 'datetime' },
}

/** 角色这张表的完整 `buildCondition` 判据表。 */
const ROLE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: ROLE_ENTITY_SCALARS,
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
