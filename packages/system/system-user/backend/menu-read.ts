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
 * `status_dictText` 不是数据库列，是 Ktor 的 `DictionaryTranslationEngine` 在
 * 序列化阶段按 `common_status` 字典把 `status` 翻成「开启/关闭」后塞进来的。
 * 不做这一步，前端 `el-tag` 会显示 `1` 而不是「开启」。
 *
 * ## 四、字典查不到时是**键缺失**，不是空串
 *
 * 182 实测（2026-11-23，`pv34` / `pv63` / `pv68`）：把一行的 `status` 改成字典里
 * 没有的 `9`，六条读路径的响应里**都没有** `status_dictText` 这个键 ——
 * 不是 `""`、不是 `null`。`get?id=1089`（status=9）的完整键集是
 * `…, visible, parent, parentId`，到此为止。
 *
 * 早先的实现写 `labels.get(...) ?? ''`，那会让 `'status_dictText' in row` 为真、
 * 前端 `el-tag` 画一个空标签而不是不画。改成键缺失后，`status_dictText` 在类型上
 * 也是可选的（`MenuView.status_dictText?: string`）。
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
 * 内联的 `parent` 对象是「完整标量 + `status_dictText`」，但它**没有**自己的
 * `parent` / `parentId` 键（`pv68`：`get?id=1089` 的 `parent` 是 1084，
 * 键集到 `status_dictText` 为止），所以不能套用 {@link MenuView}。
 */

import { platformError } from '@zjarlin/platform-http/shared'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  type ConditionClause,
  type EntityConditionSpec,
  type EntityScalar,
  type ParameterConditions,
  type QueryFieldSpec,
  EMPTY_CLAUSE,
  andCondition,
  countRows,
  entityConditions,
  likeClause,
  optional,
  optionalText,
  parameterConditions,
  readRows,
  type Ordering,
  type ProjectionColumn,
} from '@zjarlin/system-api/backend'

import type { MenuCatalogDbConnection } from './contract.ts'
import {
  assertMenuStatus,
  buildMenuBreadcrumb,
  buildMenuTree,
  enabledMenuIds,
  type MenuHierarchyNode,
  type MenuHierarchyRow,
} from './hierarchy.ts'

/** `common_status` 字典码。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * `system_menu` 的读侧列。
 *
 * 显式列名而不是 `SELECT *`：两库的列顺序不同（JVM 库把 `create_time` 放第一），
 * `SELECT *` 会让 `MenuReadRow` 的字段在 SQLite 上静默错位。
 *
 * **两个编号列走 `CAST(... AS TEXT)`**，与 `system-foundation` 的读侧同一纪律：
 * `pg` 会把 `int8` 交给驱动时保持字符串/大数，而 sql.js 会交成 JS `number` ——
 * 一旦某行的编号越过 2^53，`String(row.id)` 拿到的已经是舍入过的值，
 * `parent` 判断会认错亲、`breadcrumb?nodeId=` 也再也查不回同一行。
 * 真库里 `9000000000021` 这种 13 位编号已经在用，离 2^53 只差三次幂；
 * 在 SQL 侧就 CAST 掉，两种方言给出同一份精确原文，且不依赖驱动行为。
 */
const MENU_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(m.id AS TEXT)', as: 'id' },
  { select: 'm.createTime', as: 'create_time' },
  { select: 'm.updateTime', as: 'update_time' },
  { select: 'm.name', as: 'name' },
  { select: 'm.permission', as: 'permission' },
  { select: 'm.type', as: 'type' },
  { select: 'm.sort', as: 'sort' },
  { select: 'CAST(m.parentId AS TEXT)', as: 'parent_id' },
  { select: 'm.path', as: 'path' },
  { select: 'm.icon', as: 'icon' },
  { select: 'm.component', as: 'component' },
  { select: 'm.componentName', as: 'component_name' },
  { select: 'm.status', as: 'status' },
  { select: 'm.visible', as: 'visible' },
  { select: 'm.keepAlive', as: 'keep_alive' },
  { select: 'm.alwaysShow', as: 'always_show' },
]

/**
 * 排序子句**必须写表限定的原始列名**。
 *
 * 投影里 `id` / `parent_id` 被改成 `CAST(... AS TEXT) AS ...`，而 `ORDER BY id`
 * 在两种方言里都优先解析成**输出别名**（那个文本列）—— 于是 `id` 变成按字典序排
 * （`'9…'` 落在 `'101…'` 后面），同 `sort` 的兄弟节点顺序与 JVM 分叉，
 * `el-tree` 每次刷新都可能换位置。写成 `system_menu.id` 就没有这个歧义。
 * 同一个坑在 `system-foundation` 的读侧已经踩过并留了注释。
 */
const MENU_ORDER_BY_SORT: readonly Ordering[] = [
  { column: 'm.sort', direction: 'ASC' },
  { column: 'm.id', direction: 'ASC' },
]

/**
 * 两张表的实体元数据名与 SQL 别名。
 *
 * 实体名是 `EntitySchema.name`（TypeORM 认这个名字），不是表名；别名必须与
 * `MENU_COLUMNS` 里 `m.` 前缀、`MENU_ORDER_BY_SORT` 里的 `m.` 一致，否则
 * TypeORM 的列名翻译找不到别名，属性名会被原样拼进 SQL。
 */
const MENU_ENTITY = 'SystemMenu'
const MENU_ALIAS = 'm'
const DICT_DATA_ENTITY = 'DictData'
const DICT_ALIAS = 'dd'

interface MenuReadRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly name: unknown
  readonly permission: unknown
  readonly type: unknown
  readonly sort: unknown
  readonly parent_id: unknown
  readonly path: unknown
  readonly icon: unknown
  readonly component: unknown
  readonly component_name: unknown
  readonly status: unknown
  readonly visible: unknown
  readonly keep_alive: unknown
  readonly always_show: unknown
}

/** `/system/menu/list` 的条件。`undefined` 与空白都等于「没给」。 */
export interface MenuListQuery {
  readonly name: string | null
  readonly status: number | null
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
  /**
   * 字典翻译；**查不到时键缺失**（不是空串），见文件头第四节。
   *
   * 所以这里是可选属性而不是 `string`：`'status_dictText' in row` 必须能返回假，
   * 否则前端 `el-tag` 会画一个空标签。
   */
  readonly status_dictText?: string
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
 * 键集 = `MenuView` 的标量段（`id` / `createTime` / `updateTime` / 12 个标量 /
 * `status_dictText`），**没有** `parent` / `parentId` / `children` / `childrenIds`。
 * 182 实测（`pv64` / `pv68`）：`get?id=1089` 的 `parent` 键集到 `status_dictText`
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
  readonly status: number
  readonly type: number
  readonly visible?: boolean
  readonly status_dictText?: string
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
  readonly status_dictText?: string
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

export class MenuReadService {
  constructor(private readonly db: MenuCatalogDbConnection) {}

  async findList(query: MenuListQuery): Promise<readonly MenuView[]> {
    if (query.status !== null) {
      assertMenuStatus(query.status)
    }
    const conditions: string[] = []
    const params: Record<string, unknown> = {}
    if (query.name !== null) {
      // `optionalTrim()?.let` —— 空白名字等于没给条件，不是「搜空串」。
      const name = query.name.trim()
      if (name.length > 0) {
        conditions.push(likeClause(`${MENU_ALIAS}.name`, this.db.dialect, 'listName'))
        params.listName = `%${name}%`
      }
    }
    if (query.status !== null) {
      conditions.push(`${MENU_ALIAS}.status = :listStatus`)
      params.listStatus = query.status
    }
    const built: ConditionClause = {
      clause: conditions.join(' AND '),
      params,
      isEmpty: conditions.length === 0,
    }
    const rows = await this.menuRows((qb) => andCondition(qb, built), MENU_ORDER_BY_SORT)
    // `list` 是**纯标量**形状：不补 `children`。
    return this.scalarViews(rows)
  }

  /**
   * 启用链完整的菜单（自身与所有祖先 `status = 1`）。
   *
   * **不按 `visible` 过滤**：角色授权的数据源就是这个端点，隐藏菜单
   * （`visible = false`）也要能被授权，否则改回可见时授权已经丢了。
   */
  async findSimpleList(): Promise<readonly MenuSimpleView[]> {
    const all = await this.menuRows((qb) => qb, MENU_ORDER_BY_SORT)
    const ids = enabledMenuIds(all.map(menuHierarchyRowOf))
    if (ids.length === 0) {
      return []
    }
    // `IN (:...ids)` 的空集守卫在上一行：`ids.length === 0` 已经提前返回，
    // 于是这里永远不会生成 `IN ()`（PostgreSQL 在那种写法上是语法错误，
    // sql.js 静默回空集 —— 同一份代码在两种方言上语义不同）。
    const rows = await this.menuRows(
      (qb) => qb.where(`${MENU_ALIAS}.id IN (:...menuIds)`, { menuIds: ids }),
      MENU_ORDER_BY_SORT,
    )
    return rows.map(menuSimpleViewOf)
  }

  async findTree(keyword: string | null): Promise<readonly MenuNodeView[]> {
    // `keyword.optionalTrim()`：空白等于没给。
    const trimmed = keyword === null ? null : keyword.trim()
    const needle = trimmed !== null && trimmed.length > 0 ? trimmed : null
    const views = await this.scalarViews(
      await this.menuRows((qb) => qb, MENU_ORDER_BY_SORT),
    )
    // 纯逻辑层只认 `id/name/parentId/status`，其余字段靠交叉类型原样带出去。
    return withChildrenIds(buildMenuTree(views, needle))
  }

  async findBreadcrumb(nodeId: string): Promise<MenuBreadcrumb> {
    const views = await this.scalarViews(
      await this.menuRows((qb) => qb, MENU_ORDER_BY_SORT),
    )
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
    const rows = await this.menuRows(
      (qb) => qb.where(`CAST(${MENU_ALIAS}.id AS TEXT) = :menuGetId`, { menuGetId: id }),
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
    const built = parameterConditions(
      conditions,
      MENU_QUERY_FIELDS,
      // 菜单没有 `tenant_id` 列，所以永远不加租户条件（`visitTenantId` 传 `null`），
      // 那个列名参数也就不会被用到 —— 但仍要传一个合法的表限定列名。
      null,
      this.db.dialect,
      `${MENU_ALIAS}.tenantId`,
    )
    if (pageSize === -1 || pageSize === 0 || pageSize === NO_LIMIT) {
      const rows = await this.menuRows((qb) => andCondition(qb, built), MENU_ORDER_BY_ID_DESC)
      return { list: await this.crudViews(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await this.menuCount(built))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      // 这一页不可能有数据，但 `total` 仍要真实：前端拿它算总页数。
      return { list: [], total }
    }
    const rows = await this.menuRows(
      (qb) => andCondition(qb, built),
      MENU_ORDER_BY_ID_DESC,
      { limit: pageSize, offset },
    )
    return { list: await this.crudViews(rows), total }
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
    const built = entityConditions(condition, MENU_ENTITY_SPEC, this.db.dialect)
    const rows = await this.menuRows(
      (qb) => andCondition(qb, built),
      MENU_ORDER_BY_ID_DESC,
    )
    return this.crudViews(rows)
  }

  /** 原始行 → 标量形状，并补 `status_dictText`（查不到即键缺失）。 */
  private async scalarViews(rows: readonly MenuReadRow[]): Promise<readonly MenuView[]> {
    const labels = await this.statusLabels()
    return rows.map((row) => menuViewOf(row, labels))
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
    const labels = await this.statusLabels()
    const parents = await this.parentRows(rows)
    return rows.map((row) => menuCrudViewOf(
      row,
      labels,
      row.parent_id === null ? undefined : parents.get(String(row.parent_id)),
    ))
  }

  /** 父级行：一条 `IN` 取全部（见 {@link crudViews}）。 */
  private async parentRows(
    rows: readonly MenuReadRow[],
  ): Promise<ReadonlyMap<string, MenuReadRow>> {
    const ids = [...new Set(rows.map((row) => row.parent_id).filter((id) => id !== null))]
      .map((id) => String(id))
    if (ids.length === 0) {
      return new Map()
    }
    const found = await this.menuRows(
      (qb) => qb.where(`CAST(${MENU_ALIAS}.id AS TEXT) IN (:...parentMenuIds)`, {
        parentMenuIds: ids,
      }),
    )
    return new Map(found.map((row) => [String(row.id), row]))
  }

  /**
   * `common_status` 的 `value → label`。
   *
   * 读的是 `system_dict_data` 的真实行，不是写死 `{0: 关闭, 1: 开启}`：
   * 用户可以在字典管理页改这两条文案，写死会让「改了字典但菜单标签没变」。
   * Kotlin 的 `DictionaryLabelProviderImpl` 也是查库（静态类目后叠加数据库行）。
   */
  private async statusLabels(): Promise<ReadonlyMap<string, string>> {
    const rows = await readRows<{ value: unknown; label: unknown }>({
      manager: this.db.manager(),
      entity: DICT_DATA_ENTITY,
      alias: DICT_ALIAS,
      columns: [
        { select: `${DICT_ALIAS}.value`, as: 'value' },
        { select: `${DICT_ALIAS}.label`, as: 'label' },
      ],
      where: (qb) => qb
        .where(`${DICT_ALIAS}.dictType = :statusDict`, { statusDict: COMMON_STATUS_DICT })
        // `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，
        // 与部门 / 角色读侧同一写法；字典表取值只有 0/1，两种判据结果相同。
        .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 }),
    })
    const labels = new Map<string, string>()
    for (const row of rows) {
      labels.set(String(row.value), String(row.label))
    }
    return labels
  }

  /**
   * 菜单行的唯一读入口。
   *
   * **五个读方法都从这里出**：投影、排序只有这一份实现，于是「某个端点忘了
   * `CAST(id AS TEXT)`」「`ORDER BY` 解析成文本别名」这类缺陷在结构上不可能
   * 只发生在其中一条路径上 —— 它们以前是五条各自拼 SQL 的语句。
   */
  private menuRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<MenuReadRow[]> {
    return readRows<MenuReadRow>({
      manager: this.db.manager(),
      entity: MENU_ENTITY,
      alias: MENU_ALIAS,
      columns: MENU_COLUMNS,
      where,
      order,
      ...(page === undefined ? {} : { page }),
    })
  }

  /** 与 {@link menuRows} **同一份 WHERE** 的计数（这是 `findPage` 的 `total` 口径）。 */
  private menuCount(built: ConditionClause): Promise<number> {
    return countRows({
      manager: this.db.manager(),
      entity: MENU_ENTITY,
      alias: MENU_ALIAS,
      where: (qb) => andCondition(qb, built),
    })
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
const MENU_ORDER_BY_ID_DESC: readonly Ordering[] = [{ column: 'm.id', direction: 'DESC' }]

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
 * | `sort` / `status` / `type` | EQ int | `status=9` 回 0 行（**不报错**，与 `list` 的「只能是 0 或 1」不同） |
 *
 * 三处边界（`pv58`）：
 * - 重复键取**第一个**（`?name=a&name=b` 回 44 行，不报错）—— 与 `list` 的
 *   `single`（重复即 400）不是同一条路径；
 * - `?name=`（空串）等于没给；
 * - `?pageNo=1&pageNo=2` 是 400 `请求参数 pageNo 格式错误`（委托参数，重复即 400）。
 */
const MENU_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'alwaysShow', column: 'm.alwaysShow', kind: 'boolean', errorName: 'alwaysShow' },
  { parameter: 'component', column: 'm.component', kind: 'text', errorName: 'component' },
  { parameter: 'componentName', column: 'm.componentName', kind: 'text', errorName: 'componentName' },
  { parameter: 'icon', column: 'm.icon', kind: 'text', errorName: 'icon' },
  { parameter: 'keepAlive', column: 'm.keepAlive', kind: 'boolean', errorName: 'keepAlive' },
  { parameter: 'name', column: 'm.name', kind: 'like', errorName: 'name' },
  { parameter: 'parentId', column: 'm.parentId', kind: 'long', errorName: 'id' },
  { parameter: 'path', column: 'm.path', kind: 'text', errorName: 'path' },
  { parameter: 'permission', column: 'm.permission', kind: 'text', errorName: 'permission' },
  { parameter: 'sort', column: 'm.sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', column: 'm.status', kind: 'int', errorName: 'status' },
  { parameter: 'type', column: 'm.type', kind: 'int', errorName: 'type' },
  { parameter: 'visible', column: 'm.visible', kind: 'boolean', errorName: 'visible' },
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
const MENU_ENTITY_SCALARS: Readonly<Record<string, EntityScalar>> = {
  alwaysShow: { column: 'm.alwaysShow', kind: 'boolean' },
  component: { column: 'm.component', kind: 'text' },
  componentName: { column: 'm.componentName', kind: 'text' },
  createTime: { column: 'm.createTime', kind: 'datetime' },
  icon: { column: 'm.icon', kind: 'text' },
  id: { column: 'm.id', kind: 'long' },
  keepAlive: { column: 'm.keepAlive', kind: 'boolean' },
  name: { column: 'm.name', kind: 'text' },
  path: { column: 'm.path', kind: 'text' },
  permission: { column: 'm.permission', kind: 'text' },
  sort: { column: 'm.sort', kind: 'int' },
  status: { column: 'm.status', kind: 'int' },
  type: { column: 'm.type', kind: 'int' },
  updateTime: { column: 'm.updateTime', kind: 'datetime' },
  visible: { column: 'm.visible', kind: 'boolean' },
}

/**
 * 菜单这张表的完整 `buildCondition` 判据表。
 *
 * `ignored` 的三类形状校验各不相同（见 `assertIgnoredShape`）：`long` 走整型强转、
 * `longlist` / `associationlist` 要求数组、`association` 要求对象或 `null`。
 * 于是 `{"parentId":"abc"}` 与 `{"parent":1185}` 都是 400，而 `{"parent":{}}`
 * 与 `{"children":[]}` 是 200 —— 实测 `pv71` 逐条对上。
 */
const MENU_ENTITY_SPEC: EntityConditionSpec = {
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
    parentId: optionalParentId(row.parent_id),
    status: Number(row.status),
  }
}

/**
 * 一行的原始取值 → 完整形状（`list` 用的**纯标量**形状，无 `children`）。
 *
 * 键的**插入顺序**就是 JSON 里的键顺序，照抄 JVM 实测：
 *
 * ```
 * id, createTime, updateTime, alwaysShow, component, componentName, icon, keepAlive,
 * name, path, permission, sort, status, type, visible, parent, parentId, status_dictText
 * ```
 *
 * 前 15 个是 Jimmer 按属性名字母序排的标量，`parent` 是 fetch 进来的关联，
 * 最后两个是 Ktor 层补的（`parentId` 平铺列 + 字典翻译）。比对脚本按字节比，
 * 顺序有意义 —— 这不是「JSON 对象无序」能糊过去的：`JSON.stringify` 保序。
 */
function menuViewOf(row: MenuReadRow, labels: ReadonlyMap<string, string>): MenuView {
  const parentId = optionalParentId(row.parent_id)
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time),
    updateTime: dateTimeText(row.update_time),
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
    // 关联属性只看**外键列有没有值**，不校验父级行在不在。
    // 真库实测：12 行 `parent_id = 0` 都回 `"parent": "0"`，而库里没有 id = 0 的行。
    ...optional('parent', parentId === null ? undefined : parentId),
    parentId,
    // 字典查不到 → **键缺失**（文件头第四节）。用展开而不是 `?? ''`：
    // 后者会让 `'status_dictText' in row` 为真、前端画一个空标签。
    ...optional('status_dictText', labels.get(String(status))),
  }
}

function menuSimpleViewOf(row: MenuReadRow): MenuSimpleView {
  const parentId = optionalParentId(row.parent_id)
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
 * 键序与 `list` 的行完全一致（`id, createTime, updateTime, <12 标量>,
 * status_dictText`），只是**没有** `parent` / `parentId` / `children` 三个。
 * 182 实测（`pv64`）：`get?id=1089` 的 `parent` 键集到这里为止。
 */
function menuParentViewOf(row: MenuReadRow, labels: ReadonlyMap<string, string>): MenuParentView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time),
    updateTime: dateTimeText(row.update_time),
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
    ...optional('status_dictText', labels.get(String(status))),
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
  labels: ReadonlyMap<string, string>,
  parent: MenuReadRow | undefined,
): MenuCrudView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time),
    updateTime: dateTimeText(row.update_time),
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
    ...optional('parent', parent === undefined ? undefined : menuParentViewOf(parent, labels)),
    parentId: parent === undefined ? null : String(parent.id),
    ...optional('status_dictText', labels.get(String(status))),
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
 *    `…, visible, [parent,] children, parentId, childrenIds, status_dictText` ——
 *    `children` / `parentId` / `childrenIds` 夹在标量与字典翻译之间。`list` 的
 *    键序（`parentId` 在 `parent` 后、无 `children`）不能直接沿用。
 *    不能靠「在末尾补两个键」：那样 `status_dictText` 会跑到中间，按字节比就分叉。
 *
 * 放在这里补而不是让 `hierarchy.ts` 关心：那个文件是纯父子关系逻辑，
 * 不该知道「响应里还要带一份编号数组」这种序列化细节。
 */
function withChildrenIds(nodes: readonly MenuHierarchyNode<MenuView>[]): readonly MenuNodeView[] {
  return nodes.map((node) => {
    const { parentId, status_dictText, ...scalars } = node
    return {
      ...scalars,
      children: withChildrenIds(node.children),
      parentId,
      childrenIds: node.children.map((child) => child.id),
      // `status_dictText` 是**可选**属性：字典查不到时键必须缺失，所以不能写成
      // `status_dictText` （`exactOptionalPropertyTypes` 下那是 `string | undefined`
      // 赋给 `string?`，宿主编译直接报错）。这一条只在 `exactOptionalPropertyTypes`
      // 打开的仓库（`backend-ts`）里现形，包内 `bun x tsc` 看不到。
      ...(status_dictText === undefined ? {} : { status_dictText }),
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
