/**
 * `/system/menu` 读侧：list / simple-list / list-all-simple / tree / breadcrumb。
 *
 * 对应 Kotlin `MenuServiceImpl` 的五个读方法加 `MenuHierarchy.kt`。形状有三份，
 * 每一份都照抄 Kotlin 的 fetcher —— 这里最容易「顺手统一」，而统一就会改变前端行为：
 *
 * | 端点 | fetcher | 形状 |
 * | --- | --- | --- |
 * | `list` / `tree` / `breadcrumb` | `allScalarFields().add("parent")` | 全标量 + `children` |
 * | `simple-list` / `list-all-simple` | `name() + parent()` | 只有 `id/name/parent/parentId` |
 *
 * 两条从 182 实测出来的**序列化细节**，缺一条就与 JVM 分叉：
 *
 * 1. **值为 `null` 的列整个不出现**（`component` / `componentName` / `path` / `icon` /
 *    `permission` / `visible` / `keepAlive` / `alwaysShow`），但 `parentId` 恒在，
 *    值为 `null`。这是 Jimmer 的 `NON_NULL` 序列化 + `parentId` 是平铺标量列的组合结果。
 * 2. **关联属性 `parent` 在 `parent_id` 非 `null` 时一定出现**，值是父级编号的字符串，
 *    而且**不校验父级行是否存在**。这一条是 182 真库上数出来的，不是推理：
 *    库里 1292 行里 `parent_id IS NULL` 恰好 24 行，带 `parent` 的恰好 1268 行 ——
 *    一一对应；更关键的是 12 行 `parent_id = 0` 全都回 `"parent": "0"`，而库里
 *    **没有 id = 0 的行**。所以判据是「外键列有没有值」，不是「父级在不在表里」。
 * 3. **`list` 的行没有 `children` / `childrenIds`**，`tree` 与 `breadcrumb` 的节点
 *    两者都有、空也算 `[]`。原因在 Kotlin：`findList` 只 fetch `allScalarFields() + parent`，
 *    只有 `buildMenuTree` / `buildMenuBreadcrumb` 才走 `withChildren(...)`；
 *    而 `childrenIds` 是 `children` 关联的 id 视图，随 `children` 一起出现。
 *
 * ## 四、`status` / `status_dictText` 已随列一起消失
 *
 * 历史上本文件还补一个 `status_dictText`（Ktor 的 `DictionaryTranslationEngine`
 * 按 `common_status` 把 `status` 翻成「开启/关闭」）。`status` 与 `visible`
 * 逐行同值却各自维护（生产库 1327/1332 行相同），「改一个、读另一个」直接把
 * 2083 地区管理挡在侧栏外，所以 `system_menu.status` 由迁移 `20261124.120000`
 * 删除，`status_dictText` 也随之取消 —— 现在没有任何地方需要给菜单翻状态。
 *
 * ## 五、`get` / `page` / `list-by-condition` 是**第四份**形状
 *
 * 上一节那两份（`list` 家族 / `tree` 家族）的 `parent` 都是**裸 id 字符串**。
 * 但 `get` / `page` / `POST list-by-condition` 走的是另一条序列化路径
 * （`buildResponseFetcher` 把 `fetchPaths` 的 `parentId` 规范化成 `parent.id`，
 * 父级连标量一起取回），于是 `parent` 是**内联对象**，而且 `parentId` 的取值规则
 * 也跟着变。182 精确实测（`pv34` / `pv55` / `pv56` / `pv59` / `pv64` / `pv66` / `pv72`）：
 *
 * | `parent_id` | `list` / `tree` / `breadcrumb` | `get` / `page` / `list-by-condition` |
 * | --- | --- | --- |
 * | `NULL` | 无 `parent` 键，`parentId: null` | 无 `parent` 键，`parentId: null` |
 * | `0`（库里没有 0 号行） | `parent: "0"`，`parentId: "0"` | **无 `parent` 键**，`parentId: null` |
 * | `777`（悬空） | `parent: "777"`，`parentId: "777"` | **无 `parent` 键**，`parentId: null` |
 * | `1185`（真行） | `parent: "1185"`，`parentId: "1185"` | `parent: {…父行标量…}`，`parentId: "1185"` |
 *
 * 判据是**父行在不在表里**：`AssociationIdPropertyWriter` 取的是 `associated?.id`，
 * 关联解析不到就写 `null`（而 `NON_NULL` 序列化让 `parent` 键整个消失）。
 * `list` 家族恰好相反 —— 那边 `parent` 直出原始外键值，所以 `0` 与悬空都照原样。
 *
 * 内联的 `parent` 对象是「完整标量」，但它**没有**自己的
 * `parent` / `parentId` 键（`pv68`：`get?id=1089` 的 `parent` 是 1084，
 * 键集到 `visible` 为止），所以不能套用 {@link MenuView}。
 */

import { platformError } from '@zjarlin/platform-http/shared'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/grm-db/backend'
import {
  type EntityFilterSpec,
  type EntityFilterScalar,
  entityFilters,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
  boolOf,
  optional,
  optionalInt,
  optionalText,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

import type { MenuCatalogDbConnection } from './contract.ts'
import {
  buildMenuBreadcrumb,
  buildMenuTree,
  type MenuHierarchyNode,
  type MenuHierarchyRow,
} from './hierarchy.ts'


/**
 * `system_menu` 的读侧**模型属性名**投影。
 *
 * 显式属性清单而不是「全列」：`db.queries()` 只投影这里列出的属性，多一列少一列
 * 都会在 `MenuReadRow` 上立刻显形（类型上缺字段）。
 *
 * **两个编号列不再手写 `CAST`**：描述符把 `id` / `parentId` 声明成 `bigint`，
 * 端口自动投影成 `cast(… as text)`（见 `grm-db/backend/text.ts`）。这条口径与
 * 迁移前的手写 CAST 逐字相同 —— 裸投影在 `pg` 上会把 19 位编号舍成 `...000`，
 * `parent` 判断就会认错亲。
 */
const MENU_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'name', 'permission', 'type', 'sort', 'parentId',
  'path', 'icon', 'component', 'componentName', 'visible', 'keepAlive',
  'alwaysShow',
]

/**
 * 排序写**模型属性名**。
 *
 * 迁移前这里必须写表限定的原始列名（`m.id`），因为投影把 `id` 别名成了文本列，
 * `ORDER BY id` 在两种方言里都优先解析成输出别名（数值序变字典序，
 * `'9…'` 落在 `'101…'` 后面，`el-tree` 每次刷新都可能换位置）。现在端口走
 * `ExpressionOrder(table.id, …)`，别名不参与解析，那个坑在结构上消失了。
 */
const MENU_ORDER_BY_SORT: readonly QueryOrder[] = [
  { property: 'sort', direction: 'asc' },
  { property: 'id', direction: 'asc' },
]

/**
 * 模型名（`grm-db` 的 `modelNamed()` 口径，不是表名）。
 *
 * 用**模型名**而不是 import 实体常量：本包只依赖 `grm-db` 的端口形状，
 * 实体注册是宿主的责任（`registerGrmModels()` 从 `SYSTEM_ENTITIES` 建模型）。
 * 名字打错会在第一次查询时报 `grm-db: 没有名为 "X" 的模型` 并列出已注册清单。
 */
const MENU_MODEL = 'SystemMenu'

/** 一行 `system_menu`（`db.queries()` 的返回形状：属性名，不是列名）。 */
interface MenuReadRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly name: unknown
  readonly permission: unknown
  readonly type: unknown
  readonly sort: unknown
  readonly parentId: unknown
  readonly path: unknown
  readonly icon: unknown
  readonly component: unknown
  readonly componentName: unknown
  readonly visible: unknown
  readonly keepAlive: unknown
  readonly alwaysShow: unknown
}

/**
 * 菜单读侧需要的连接面。
 *
 * 收窄到 `queries` 一项：读侧只有「谓词读」，没有事务、没有写入、没有模型注册。
 * 与 `system-post` 的 `PostDbConnection` / `system-tenant` 的 `TenantDbConnection`
 * 同一手法 —— 名单是枚举的，`Db` 上多一个入口时这里不会自动获得它。
 */
export type MenuReadDbConnection = Pick<Db, 'queries'>

/** `/system/menu/list` 的条件。`undefined` 与空白都等于「没给」。 */
export interface MenuListQuery {
  readonly name: string | null
}

/** `/system/menu/breadcrumb` 的响应。 */
export interface MenuBreadcrumb {
  readonly nodeId: string
  readonly nodes: readonly MenuNodeView[]
  readonly breadcrumbText: string
}

/**
 * `list` 的完整标量形状。
 *
 * 可选字段用 `?` 而不是 `| null`：`null` 值会被 `JSON.stringify` 写成 `null`，
 * 而 JVM 是**整个键不出现**。用可选属性才能让「键缺失」成为类型的一部分，
 * 也让 `toEqual` 在测试里真的能比出差异。
 *
 * 这里**故意没有 `children`**：`/system/menu/list` 的行是纯标量，JVM 侧不回子节点。
 * 把 `children: []` 塞进来会让前端「先取 list 再自己拼树」的旧代码以为
 * 树已经拼好了，看到一堆空数组。
 */
export interface MenuView extends MenuHierarchyRow {
  readonly createTime: string
  readonly updateTime: string
  readonly type: number
  readonly sort: number
  readonly parent?: string
  readonly permission?: string
  readonly path?: string
  readonly icon?: string
  readonly component?: string
  readonly componentName?: string
  readonly visible?: boolean
  readonly keepAlive?: boolean
  readonly alwaysShow?: boolean
}

/**
 * `tree` / `breadcrumb` 的节点形状：标量 + `children` + `childrenIds`。
 *
 * `childrenIds` 是 `children` 的 id 视图，两者**同时出现、同时为空**。前端的
 * `el-tree` 与「展开时按需加载子节点」都读 `childrenIds` —— 少给这个键，
 * 懒加载会一直认为「还没有子节点」。
 */
export interface MenuNodeView extends MenuView {
  readonly children: readonly MenuNodeView[]
  readonly childrenIds: readonly string[]
}

/** 精简形状（`simple-list` / `list-all-simple`）。 */
export interface MenuSimpleView {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** 只在 `parent_id` 有值时出现（裸外键值，不看父行在不在）。 */
  readonly parent?: string
}

/**
 * `get` / `page` / `POST list-by-condition` 里的父级内联对象。
 *
 * 键集 = `MenuView` 的标量段（`id` / `createTime` / `updateTime` / 11 个标量），
 * **没有** `parent` / `parentId` / `children` / `childrenIds`。
 * 182 实测（`pv64` / `pv68`）：`get?id=1089` 的 `parent` 键集到 `visible`
 * 为止，`1084` 自己挂在 `1083` 下也不会再嵌一层。
 */
export interface MenuParentView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly alwaysShow?: boolean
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
 * `get` / `page` / `POST list-by-condition` 的行形状（文件头第五节）。
 *
 * 与 {@link MenuView} 的两处差别：`parent` 是内联对象，`parentId` 在父行解析不到时
 * 是 `null`（不是原始外键值）。
 */
export interface MenuCrudView extends MenuHierarchyRow {
  readonly createTime: string
  readonly updateTime: string
  readonly type: number
  readonly sort: number
  readonly parent?: MenuParentView
  readonly permission?: string
  readonly path?: string
  readonly icon?: string
  readonly component?: string
  readonly componentName?: string
  readonly visible?: boolean
  readonly keepAlive?: boolean
  readonly alwaysShow?: boolean
}

/** `/system/menu/page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface MenuPage {
  readonly list: readonly MenuCrudView[]
  readonly total: string
}

/**
 * `page` / 六个别名共用的条件：参数名 → 原始字符串数组。
 *
 * 就是 `legacy-conditions.ts` 的 `ParameterConditions`；起别名只为读起来贴合菜单。
 */
export type MenuConditions = ParameterConditions

@Single()
export class MenuReadService {
  constructor(@inject(GRM_DB) private readonly db: MenuReadDbConnection) {}

  async findList(query: MenuListQuery): Promise<readonly MenuView[]> {
    const filters: FieldFilter[] = []
    if (query.name !== null) {
      // `optionalTrim()?.let` —— 空白名字等于没给条件，不是「搜空串」。
      const name = query.name.trim()
      if (name.length > 0) {
        filters.push({ kind: 'contains', property: 'name', value: name })
      }
    }
    const rows = await this.menuRows(filters, MENU_ORDER_BY_SORT)
    // `list` 是**纯标量**形状：不补 `children`。
    return this.scalarViews(rows)
  }

  /**
   * 全部菜单，**不按 `visible` 过滤**。
   *
   * 这个端点是角色授权的数据源，而 `visible = false` 只是「不进侧栏」的详情页：
   * 它照样要能被授权、被直链打开。这里若按 `visible` 剪枝，详情页就永远授不到权，
   * 侧栏与授权两套判据也会重新长出第二个「启用」概念。
   *
   * 判据只此一条：`visible` 决定**侧栏**，`simple-list` 决定**授权范围**，
   * 两者互不约束。侧栏那一侧的滤枝在前端（`buildNavigation`）与
   * `system-auth` 的 `hasVisibleAncestors()`，都不在这里。
   */
  async findSimpleList(): Promise<readonly MenuSimpleView[]> {
    const rows = await this.menuRows([], MENU_ORDER_BY_SORT)
    return rows.map(menuSimpleViewOf)
  }

  async findTree(keyword: string | null): Promise<readonly MenuNodeView[]> {
    // `keyword.optionalTrim()`：空白等于没给。
    const trimmed = keyword === null ? null : keyword.trim()
    const needle = trimmed !== null && trimmed.length > 0 ? trimmed : null
    const views = await this.scalarViews(await this.menuRows([], MENU_ORDER_BY_SORT))
    // 纯逻辑层只认 `id/name/parentId/visible`，其余字段靠交叉类型原样带出去。
    return withChildrenIds(buildMenuTree(views, needle))
  }

  async findBreadcrumb(nodeId: string): Promise<MenuBreadcrumb> {
    const views = await this.scalarViews(await this.menuRows([], MENU_ORDER_BY_SORT))
    const nodes = withChildrenIds(buildMenuBreadcrumb(views, nodeId))
    return {
      nodeId,
      nodes,
      // Kotlin: `nodes.joinToString(" / ") { menu -> menu.name }`，从根到叶。
      breadcrumbText: nodes.map((node) => node.name).join(' / '),
    }
  }

  /**
   * `GET /system/menu/get?id=`。
   *
   * 形状与 `page` 的行相同（第四份，文件头第五节）：`parent` 是内联对象、
   * `parentId` 在父行解析不到时是 `null`。不存在时回 `null`（不是 404）——
   * 182 实测 `pv67`：`get?id=999999` 是 `200 data:null`。
   *
   * `id` 由路由层的 `legacyIdentifier` 解析（缺 → `请求参数 id 不能为空`，
   * 空串 / 非数字 → `请求参数 id 格式错误`）。
   */
  async findOne(id: string): Promise<MenuCrudView | null> {
    // `id` 是 `long`：判据用 `equals` + **字符串**值（19 位编号过 `Number` 会丢精度），
    // 端口把它原样绑到 `cast(id as text) = cast($1 as text)` 两侧 —— 两种方言都精确。
    const rows = await this.menuRows(
      [{ kind: 'equals', property: 'id', value: id }],
      [],
      { limit: 1 },
    )
    const [view] = await this.crudViews(rows)
    return view ?? null
  }

  /**
   * `GET /system/menu/page?pageNo=&pageSize=`。
   *
   * 逐条对齐 `PersistentCrudOperations.page`（与 `DeptReadService.findPage` 同一份
   * 判据表，因为那是平台通用实现，两边没有任何表相关的分支）。182 实测
   * （`pv65`，`wt-jvm-post` / `wt_dept_cmp`，全表 926 行）：
   *
   * | 输入 | 结果 |
   * | --- | --- |
   * | `pageSize ∈ {-1, 0, 2147483647}` | 全量、`ORDER BY id DESC`，`total` = 926；**无视 `pageNo`**（`pageNo=3` / `2` 都回第一页） |
   * | 其余且 `pageNo <= 0` | `{list: [], total: "0"}`（不是全表数） |
   * | 其余且 `pageSize <= -2` | `pageSize=-2` 单独是 `offset is too big`；`pageSize=-2&pageNo=0` 先命中上一条回空页 |
   * | `offset >= 总行数` | `{list: [], total: "926"}`（`pageNo=464&pageSize=2` 恰好越界） |
   * | `pageSize = 2147483646&pageNo=2` | 第二页、0 行（`2147483646` 是正常分页，不触发「不限」） |
   *
   * **唯一的偏离**是 `pageSize <= -2` 的文案：JVM 回 `offset is too big`（Jimmer
   * 内部守卫的英文），这里回 400 `分页范围非法`，与 `system-foundation` /
   * `system-runtime-crud` / 部门 / 角色的既有口径一致 —— 四个模块各回一种文案比
   * 偏离本身更难排查。台账已按「有意偏离」记账。
   *
   * 行序是 `ORDER BY id DESC`（不是 `sort`）：实测 `page` 与
   * `list-by-condition` 的第一页都是 `6208, 6207, …`，而 `list` 是 `sort ASC, id ASC`。
   */
  async findPage(
    pageNo: number,
    pageSize: number,
    conditions: MenuConditions = {},
  ): Promise<MenuPage> {
    // 菜单没有 `tenant_id` 列，所以 `parameterFilters` 不带租户判据（它本来也不挂
    // 租户条件 —— 租户那一列由各模块自己追加，见 `system-api` 的 `parameterFilters`）。
    const filters = parameterFilters(conditions, MENU_QUERY_FIELDS)
    if (pageSize === -1 || pageSize === 0 || pageSize === NO_LIMIT) {
      const rows = await this.menuRows(filters, MENU_ORDER_BY_ID_DESC)
      return { list: await this.crudViews(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = await this.menuCount(filters)
    if (!Number.isSafeInteger(offset) || offset >= total) {
      // 这一页不可能有数据，但 `total` 仍要真实：前端拿它算总页数。
      return { list: [], total: String(total) }
    }
    const rows = await this.menuRows(filters, MENU_ORDER_BY_ID_DESC, { limit: pageSize, offset })
    return { list: await this.crudViews(rows), total: String(total) }
  }

  /**
   * `POST /system/menu/list-by-condition`。
   *
   * 走 `PersistentCrudOperations.listByCondition` → `buildCondition`（拿一个实体当
   * 条件），与 `page` / 六个别名的 `buildParameterCondition`（按 `queryFields` 拼条件）
   * **不是同一条路径**。182 实测（`pv58` / `pv71`，`wt-jvm-post` / `wt_dept_cmp`）：
   *
   * | 请求体 | 结果 |
   * | --- | --- |
   * | `{}` / 空体 / 字面量 `null` | 无条件，926 行，`ORDER BY id DESC` |
   * | `{"name":"流程"}` | 32 行（`ilike '%流程%'`，**不 trim**：`"流程 "` 回 0 行） |
   * | `{"name":123}` | **0 行**（数字被强转成 `"123"` 再当模糊串） |
   * | `{"component":"INFRA"}` | 14 行（大小写不敏感） |
   * | `{"alwaysShow":1}` / `{"alwaysShow":"true"}` | 925 行（Jackson 宽松强转） |
   * | `{"sort":1.9}` | 按 `1` 过滤（浮点截断）；`{"sort":"2"}` 按 `2` |
   * | `{"parentId":1185}` / `{"updaterId":1}` / `{"creatorId":1}` | **926 行**（id 视图别名被 `supportsEntityCondition()` 跳过） |
   * | `{"children":[]}` / `{"menuIds":[]}` | 926 行（集合同理跳过） |
   * | `{"parent":{}}` / `{"updater":{"id":1}}` | 926 行（关联只做形状校验） |
   * | `{"parentId":"abc"}` / `{"visible":"abc"}` | 400（Jackson 英文栈，TS 归一成 `请求参数 <name> 格式错误`） |
   * | `{"parent":1185}` / `{"children":5}` | 400（关联位置给裸标量 / 集合位置给标量） |
   * | `{"zzz":1}` | 926 行（未知键被忽略） |
   *
   * 请求体形状错误（数组、标量、坏 JSON）在路由层拦成 400；关联字段给了裸标量也
   * 拦成 400 —— JVM 那里是 Jackson 的英文 `Cannot construct instance of …$Builder`，
   * 前端没有任何分支按它分类。
   */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly MenuCrudView[]> {
    const rows = await this.menuRows(
      entityFilters(condition, MENU_ENTITY_SPEC),
      MENU_ORDER_BY_ID_DESC,
    )
    return this.crudViews(rows)
  }

  /** 原始行 → 标量形状。 */
  private async scalarViews(rows: readonly MenuReadRow[]): Promise<readonly MenuView[]> {
    return rows.map((row) => menuViewOf(row))
  }

  /**
   * 原始行 → 第四份形状（`get` / `page` / `list-by-condition`）。
   *
   * 父级单独查一次而不是 JOIN：父级的形状是「标量 + 字典翻译」的子集，用 JOIN 会
   * 多出一列 `parent_*` 前缀映射，且同一父级会被重复取回。这里按需去重，一条
   * `IN` 拿到全部父级。
   *
   * 查不到（`parent_id = 0`、或指向已删除的菜单）时父级为 `undefined`：
   * `parent` 键缺失、`parentId` 输出 `null` —— 这是 `AssociationIdPropertyWriter`
   * 的取值（`associated?.id`），也是 182 上 `parent_id = 0` 那行的实测结果
   * （`pv59`：`get?id=1083` 的 `parentId` 是 `null`，而 `list` 里同一行是 `"0"`）。
   */
  private async crudViews(rows: readonly MenuReadRow[]): Promise<readonly MenuCrudView[]> {
    if (rows.length === 0) {
      return []
    }
    const parents = await this.parentRows(rows)
    return rows.map((row) => menuCrudViewOf(
      row,
      row.parentId === null ? undefined : parents.get(String(row.parentId)),
    ))
  }

  /** 父级行：一条 `IN` 取全部（见 {@link crudViews}）。 */
  private async parentRows(
    rows: readonly MenuReadRow[],
  ): Promise<ReadonlyMap<string, MenuReadRow>> {
    const ids = [...new Set(rows.map((row) => row.parentId).filter((id) => id !== null))]
      .map((id) => String(id))
    if (ids.length === 0) {
      return new Map()
    }
    const found = await this.menuRows([{ kind: 'oneOf', property: 'id', value: ids }])
    return new Map(found.map((row) => [String(row.id), row]))
  }

  /**
   * 菜单行的唯一读入口。
   *
   * **五个读方法都从这里出**：投影、排序只有这一份实现，于是「某个端点忘了
   * `CAST(id AS TEXT)`」「`ORDER BY` 解析成文本别名」这类缺陷在结构上不可能
   * 只发生在其中一条路径上 —— 它们以前是五条各自拼 SQL 的语句。
   */
  private menuRows(
    filters: readonly FieldFilter[],
    orders: readonly QueryOrder[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<MenuReadRow[]> {
    const port = this.port()
    if (page === undefined) {
      return port.list({ filters, orders })
    }
    return port.range({ filters, orders, limit: page.limit, offset: page.offset ?? 0 })
  }

  /** 与 {@link menuRows} **同一份 WHERE** 的计数（这是 `findPage` 的 `total` 口径）。 */
  private menuCount(filters: readonly FieldFilter[]): Promise<number> {
    return this.port().count({ filters })
  }

  /** 菜单行的唯一投影入口：属性清单只有这一份。 */
  private port(): QueryPort<MenuReadRow> {
    return this.db.queries<MenuReadRow>(MENU_MODEL, MENU_PROPERTIES)
  }
}

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」，见 {@link MenuReadService.findPage}。 */
const NO_LIMIT = 2147483647

/**
 * `page` 与六个别名共用的 `ORDER BY id DESC`。
 *
 * 必须写表限定的原始列名：投影里 `id` 被改成 `CAST(... AS TEXT) AS id`，
 * `ORDER BY id` 在两种方言里都优先解析成那个文本别名，于是变成字典序
 * （`'9…'` 落在 `'101…'` 后面）。同一个坑在 `system-foundation` 与部门读侧都踩过。
 */
const MENU_ORDER_BY_ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/**
 * `queryFields` 的十三个条件（契约 `MODEL:systemMenu`，见 `menu_contract.json`）。
 *
 * 运算符与 `errorName` 逐条来自契约，不是猜的：
 *
 * | 参数 | 运算符 | 实测（`pv58`，`wt-jvm-post` / `wt_dept_cmp`） |
 * | --- | --- | --- |
 * | `alwaysShow` | EQ bool | `true` 回 925 行；`1` / `TRUE` → 400 `请求参数 alwaysShow 格式错误` |
 * | `component` / `componentName` / `icon` / `path` / `permission` | EQ text | `abc` 回 0 行（**精确等值**，不是 LIKE） |
 * | `keepAlive` / `visible` | EQ bool | `abc` → 400 `请求参数 keepAlive` / `visible 格式错误` |
 * | `name` | LIKE(ANYWHERE) | `流程` 回 32 行 |
 * | `parentId` | EQ long（id 视图） | `1185` 回 3 行；`abc` → 400 `请求参数 id 格式错误`（文案是 `id`，不是 `parentId`） |
 * | `sort` / `type` | EQ int | `sort=999` 回 0 行（**不报错**） |
 *
 * 三处边界（`pv58`）：
 * - 重复键取**第一个**（`?name=a&name=b` 回 44 行，不报错）—— 与 `list` 的
 *   `single`（重复即 400）不是同一条路径；
 * - `?name=`（空串）等于没给；
 * - `?pageNo=1&pageNo=2` 是 400 `请求参数 pageNo 格式错误`（委托参数，重复即 400）。
 */
const MENU_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'alwaysShow', property: 'alwaysShow', kind: 'boolean', errorName: 'alwaysShow' },
  { parameter: 'component', property: 'component', kind: 'text', errorName: 'component' },
  { parameter: 'componentName', property: 'componentName', kind: 'text', errorName: 'componentName' },
  { parameter: 'icon', property: 'icon', kind: 'text', errorName: 'icon' },
  { parameter: 'keepAlive', property: 'keepAlive', kind: 'boolean', errorName: 'keepAlive' },
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'parentId', property: 'parentId', kind: 'long', errorName: 'id' },
  { parameter: 'path', property: 'path', kind: 'text', errorName: 'path' },
  { parameter: 'permission', property: 'permission', kind: 'text', errorName: 'permission' },
  { parameter: 'sort', property: 'sort', kind: 'int', errorName: 'sort' },
  { parameter: 'type', property: 'type', kind: 'int', errorName: 'type' },
  { parameter: 'visible', property: 'visible', kind: 'boolean', errorName: 'visible' },
]

/**
 * `buildCondition` 会真正参与过滤的标量属性 —— `supportsEntityCondition()`
 * （`!isTransient && !isFormula && !isView && !category.isList && !isAssociation`）
 * 之后剩下的那批。
 *
 * 由 `SystemMenu` 的列集合与实测交叉确认（`pv71`）：
 * `createTime` / `updateTime` 参与过滤（`buildCondition` 不看 `queryFields`，
 * `{"createTime":"2021-02-26 02:18:24"}` 回 1 行）；`updater` / `creator` / `parent`
 * （关联）、`children` / `childrenIds`（集合）、`parentId` / `updaterId` / `creatorId`
 * （id 视图）**不在**这里，它们走 {@link MENU_ENTITY_IGNORED}。
 */
const MENU_ENTITY_SCALARS: Readonly<Record<string, EntityFilterScalar>> = {
  alwaysShow: { property: 'alwaysShow', kind: 'boolean' },
  component: { property: 'component', kind: 'text' },
  componentName: { property: 'componentName', kind: 'text' },
  createTime: { property: 'createTime', kind: 'datetime' },
  icon: { property: 'icon', kind: 'text' },
  id: { property: 'id', kind: 'long' },
  keepAlive: { property: 'keepAlive', kind: 'boolean' },
  name: { property: 'name', kind: 'text' },
  path: { property: 'path', kind: 'text' },
  permission: { property: 'permission', kind: 'text' },
  sort: { property: 'sort', kind: 'int' },
  type: { property: 'type', kind: 'int' },
  updateTime: { property: 'updateTime', kind: 'datetime' },
  visible: { property: 'visible', kind: 'boolean' },
}

/**
 * 菜单这张表的完整 `buildCondition` 判据表。
 *
 * `ignored` 的三类形状校验各不相同（见 `assertIgnoredShape`）：`long` 走整型强转、
 * `longlist` / `associationlist` 要求数组、`association` 要求对象或 `null`。
 * 于是 `{"parentId":"abc"}` 与 `{"parent":1185}` 都是 400，而 `{"parent":{}}`
 * 与 `{"children":[]}` 是 200 —— 实测 `pv71` 逐条对上。
 */
const MENU_ENTITY_SPEC: EntityFilterSpec = {
  scalars: MENU_ENTITY_SCALARS,
  ignored: {
    parentId: 'long',
    updaterId: 'long',
    creatorId: 'long',
    children: 'associationlist',
    childrenIds: 'longlist',
    parent: 'association',
    updater: 'association',
    creator: 'association',
  },
}

function menuHierarchyRowOf(row: MenuReadRow): MenuHierarchyRow {
  return {
    id: String(row.id),
    name: String(row.name),
    parentId: optionalParentId(row.parentId),
    visible: row.visible,
  }
}

/**
 * 一行的原始取值 → 完整形状（`list` 用的**纯标量**形状，无 `children`）。
 *
 * 键的**插入顺序**就是 JSON 里的键顺序，照抄 JVM 实测：
 *
 * ```
 * id, createTime, updateTime, alwaysShow, component, componentName, icon, keepAlive,
 * name, path, permission, sort, type, visible, parentId
 * ```
 *
 * 前 14 个是 Jimmer 按属性名字母序排的标量，最后 `parentId` 是平铺标量列。比对
 * 脚本按字节比，顺序有意义 —— 这不是「JSON 对象无序」能糊过去的：`JSON.stringify` 保序。
 */
function menuViewOf(row: MenuReadRow): MenuView {
  const parentId = optionalParentId(row.parentId)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime),
    updateTime: dateTimeText(row.updateTime),
    ...optional('alwaysShow', optionalBool(row.alwaysShow)),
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
    // 关联属性只看**外键列有没有值**，不校验父级行在不在。
    // 真库实测：12 行 `parent_id = 0` 都回 `"parent": "0"`，而库里没有 id = 0 的行。
    ...optional('parent', parentId === null ? undefined : parentId),
    parentId,
  }
}

function menuSimpleViewOf(row: MenuReadRow): MenuSimpleView {
  const parentId = optionalParentId(row.parentId)
  return {
    id: String(row.id),
    name: String(row.name),
    // 与 `menuViewOf` 同一判据：`parent_id` 非 `null` 就有 `parent`。
    ...(parentId === null ? {} : { parent: parentId }),
    parentId,
  }
}

/**
 * 父级内联对象（`get` / `page` / `list-by-condition` 的 `parent`）。
 *
 * 键序与 `list` 的行完全一致（`id, createTime, updateTime, <11 标量>`），
 * 只是**没有** `parent` / `parentId` / `children` 三个。
 * 182 实测（`pv64`）：`get?id=1089` 的 `parent` 键集到这里为止。
 */
function menuParentViewOf(row: MenuReadRow): MenuParentView {
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime),
    updateTime: dateTimeText(row.updateTime),
    ...optional('alwaysShow', optionalBool(row.alwaysShow)),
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
 * `get` / `page` / `list-by-condition` 的行（文件头第五节）。
 *
 * `parentId` **不是**原始外键值：父行解析不到时写 `null`（`0` 与悬空都是这样），
 * 因为 `AssociationIdPropertyWriter` 取的是 `associated?.id`。`parent` 键同理 ——
 * 关联解析不到时整个键消失（`NON_NULL` 序列化）。
 */
function menuCrudViewOf(
  row: MenuReadRow,
  parent: MenuReadRow | undefined,
): MenuCrudView {
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime),
    updateTime: dateTimeText(row.updateTime),
    ...optional('alwaysShow', optionalBool(row.alwaysShow)),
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
    ...optional('parent', parent === undefined ? undefined : menuParentViewOf(parent)),
    parentId: parent === undefined ? null : String(parent.id),
  }
}

/**
 * 给树 / 面包屑节点补 `children` 与 `childrenIds`，并按 JVM 的键序重排。
 *
 * 两件事都不能省：
 *
 * 1. **`childrenIds` 必须出现**（空也是 `[]`）：它是 `children` 关联的 id 视图，
 *    JVM 侧两者永远同在。前端的「展开时按需加载」读的就是它，缺了会一直认为没子节点。
 * 2. **键序要重建**：JVM 的节点是
 *    `…, visible, [parent,] children, parentId, childrenIds` ——
 *    `children` / `parentId` / `childrenIds` 夹在标量之间。`list` 的
 *    键序（`parentId` 在 `parent` 后、无 `children`）不能直接沿用。
 *    不能靠「在末尾补两个键」：那样 `parentId` 会跑到 `childrenIds` 前后不一。
 *
 * 放在这里补而不是让 `hierarchy.ts` 关心：那个文件是纯父子关系逻辑，
 * 不该知道「响应里还要带一份编号数组」这种序列化细节。
 */
function withChildrenIds(nodes: readonly MenuHierarchyNode<MenuView>[]): readonly MenuNodeView[] {
  return nodes.map((node) => {
    const { parentId, ...scalars } = node
    return {
      ...scalars,
      children: withChildrenIds(node.children),
      parentId,
      childrenIds: node.children.map((child) => child.id),
    }
  })
}

/**
 * 可空布尔：`null` / `undefined` → 键缺失。
 *
 * 不能复用共享层的 `boolOf`：那个把任何值都翻成布尔（`boolOf(null)` 是 `false`），
 * 而这里要区分「列是 NULL」与「列是 false」—— 前者必须让键整个消失。
 */
function optionalBool(value: unknown): boolean | undefined {
  return value === null || value === undefined ? undefined : Boolean(value)
}

function optionalParentId(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/** 时间列在 pg 上是 `Date`、在 sql.js 上是 TEXT，统一成 `yyyy-MM-dd HH:mm:ss`。 */
function dateTimeText(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }
  if (value instanceof Date) {
    const pad = (part: number): string => String(part).padStart(2, '0')
    return (
      `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}` +
      ` ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`
    )
  }
  const text = String(value)
  // sql.js 的 TEXT 可能带毫秒；Kotlin 侧是 `yyyy-MM-dd HH:mm:ss`，截到秒。
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}
