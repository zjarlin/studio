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
 */

import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  type ConditionClause,
  likeClause,
  andCondition,
  type Ordering,
  type ProjectionColumn,
  readRows,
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
  readonly status_dictText: string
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
  /** 只在 `parent_id` 指向真实行时出现。 */
  readonly parent?: string
}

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

  /** 原始行 → 标量形状，并补 `status_dictText`。 */
  private async scalarViews(rows: readonly MenuReadRow[]): Promise<readonly MenuView[]> {
    const labels = await this.statusLabels()
    return rows.map((row) => {
      const view = menuViewOf(row)
      return { ...view, status_dictText: labels.get(String(view.status)) ?? '' }
    })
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
  ): Promise<MenuReadRow[]> {
    return readRows<MenuReadRow>({
      manager: this.db.manager(),
      entity: MENU_ENTITY,
      alias: MENU_ALIAS,
      columns: MENU_COLUMNS,
      where,
      order,
    })
  }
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
function menuViewOf(row: MenuReadRow): MenuView {
  const parentId = optionalParentId(row.parent_id)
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
    status: Number(row.status),
    type: Number(row.type),
    ...optional('visible', optionalBool(row.visible)),
    // 关联属性只看**外键列有没有值**，不校验父级行在不在。
    // 真库实测：12 行 `parent_id = 0` 都回 `"parent": "0"`，而库里没有 id = 0 的行。
    ...optional('parent', parentId === null ? undefined : parentId),
    parentId,
    status_dictText: '',
  }
}

/**
 * `null` / `undefined` → 不产生键；有值 → `{ [key]: value }`。
 *
 * 直接写 `...(value === null ? {} : { field: value })` 会对同一个取值求值两次，
 * 十二个可选列展开下来既难读又容易漏掉一处判断。
 */
function optional<K extends string, V>(
  key: K,
  value: V | undefined,
): Record<K, V> | Record<string, never> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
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
      status_dictText,
    }
  })
}

function optionalParentId(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function optionalText(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

function optionalBool(value: unknown): boolean | undefined {
  return value === null || value === undefined ? undefined : Boolean(value)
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
