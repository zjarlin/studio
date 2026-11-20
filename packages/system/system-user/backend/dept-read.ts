/**
 * `/system/dept` 读侧：六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、
 * `POST list-by-condition`。
 *
 * 对应 Kotlin 三段实现：
 * - 通用 CRUD `PersistentCrudOperations.{simpleList,page,findById,listByCondition}`
 *   （`/system/dept/{simple-list,list,list-all,list-simple,list-all-simple,list-by-condition}`、
 *   `page`、`get`）；
 * - `DepartmentServiceImpl.{findTree,findBreadcrumb}` 加 `DepartmentHierarchy.kt`；
 * - 契约 `MODEL:systemDept` 的 `fetchPaths` / `excludePaths` / `queryFields`。
 *
 * **写侧没迁**：`create` / `upsert` / `update` / `delete` / `delete-list` /
 * `change-parent` / `move` / `export-excel` 依赖 `CrudMutationSpi` 的生命周期钩子，
 * TS 侧还没有对应 SPI，模块对这些路径回 `NOT_HANDLED` → 404 `请求地址不存在`。
 *
 * ## 三个形状，全部来自 182 实测（不是推理）
 *
 * | 端点 | Kotlin 来源 | `parent` 形状 | `personInCharge` |
 * | --- | --- | --- | --- |
 * | 六个 `SIMPLE_LIST` 别名 / `page` / `get` / `POST list-by-condition` | `buildResponseFetcher` | 内联**对象** | 内联对象 |
 * | `tree` / `breadcrumb` | `findAllBlocking()` + `withChildren` | **裸 id 字符串** | 不带 |
 *
 * 同一个字段两种形状不是笔误，是两条序列化路径：
 *
 * - `buildResponseFetcher` 把 `fetchPaths` 里的 `parentId` 规范化成 `parent.id`，
 *   于是父级**只加载了主键**；但父级同时是「关联对象」出口，`parent` 属性本身仍然在，
 *   只加载主键的关联由 `IdOnlyValueSerializer` 写成裸 id —— 而这里父级还带了
 *   `allScalarFields()`，所以 `list` 里 `parent` 是对象。
 * - `tree` 走 `findAllBlocking()` + `withChildren`，`withChildren` 用 `Internal.produce`
 *   **重建**实体，重建后父级退化成「只有外键值」的形态，于是 `parent` 直出
 *   `"100"` 这样的字符串，`parent_id = 0` 也原样回 `"0"`。
 *
 * 结果就是：`list` 的 `parent` 是 `{id, createTime, …, status_dictText}` 对象且
 * `parent_id = 0` 时**整个键缺失**；`tree` 的 `parent` 是 `"0"` 这样的字符串。
 * **照抄，不要统一。**
 *
 * ## 键序也是契约
 *
 * `JSON.stringify` 保序，对拍脚本按字节比，所以下面每个 `*View` 函数的对象字面量
 * 顺序都必须保持。JVM 的顺序来自「`allScalarFields()` 按属性名字母序 + 关联按名字
 * 字母序追加 + `AssociationIdPropertyWriter` 追加 `<name>Id` + Ktor 补 `status_dictText`」：
 *
 * ```
 * id, createTime, updateTime, [email], leafFlag, name, [phone], sort, status, [tenantId],
 * [parent], [personInCharge], parentId, personInChargeId, status_dictText
 * ```
 *
 * `parentId` / `personInChargeId` **恒在**、值可为 `null`
 * （`AssociationIdPropertyWriter` 只要关联被 fetch 过就写，不看值是不是空）；
 * 其余可空列（`email` / `phone` / `tenantId` / `updateTime` / `name` / `sort`）为 `null`
 * 时**整个键不出现**（`NON_NULL` 序列化）。
 */

import { toDialectPlaceholders } from '@zjarlin/platform-db/shared'
import { platformError } from '@zjarlin/platform-http/shared'
import type { MenuCatalogDbConnection } from './contract.ts'
import {
  buildDeptBreadcrumb,
  buildDeptTree,
  type DeptHierarchyNode,
  type DeptHierarchyRow,
} from './dept-hierarchy.ts'

/** `common_status` 字典码。部门、负责人、父级三处共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * 部门列的投影。
 *
 * 编号列走 `CAST(... AS TEXT)`，与菜单读侧同一纪律：`pg` 会把 `int8` 交给驱动时
 * 保持字符串，而 sql.js 会交成 JS `number` —— 一旦编号越过 2^53，`String(row.id)`
 * 拿到的已经是舍入过的值，`parent` 认错亲、`breadcrumb?nodeId=` 再也查不回同一行。
 * 在 SQL 侧就 CAST 掉，两种方言给出同一份精确原文。
 *
 * 不选 `updater` / `creator`：`buildResponseFetcher` 的 `fetchPaths` 里没有它们，
 * `allScalarFields()` 也不覆盖关联，实测响应里确实没有这两个键。
 */
const DEPT_COLUMNS = [
  'CAST(id AS TEXT) AS id',
  'create_time',
  'update_time',
  'email',
  'leaf_flag',
  'name',
  'phone',
  'sort',
  'status',
  'CAST(tenant_id AS TEXT) AS tenant_id',
  'CAST(parent_id AS TEXT) AS parent_id',
  'CAST(leader_user_id AS TEXT) AS leader_user_id',
].join(', ')

/**
 * `system_users` 的投影：`allScalarFields()` 减去 `excludePaths` 里的 `password`。
 *
 * 二十个标量一个不能少 —— 负责人的形状是「全标量、null 即缺键」，少投影一列
 * 不会报错，只会让某个真实用户填过的字段在响应里静默消失。
 */
const USER_COLUMNS = [
  'CAST(id AS TEXT) AS id',
  'create_time',
  'update_time',
  'avatar',
  'detail_address',
  'email',
  'entry_date',
  'id_card',
  'login_date',
  'login_ip',
  'mobile',
  'nation',
  'native_place',
  'nickname',
  'realname',
  'remark',
  'sex',
  'status',
  'CAST(tenant_id AS TEXT) AS tenant_id',
  'user_type',
  'username',
  'work_no',
].join(', ')

/**
 * 排序子句必须写表限定的**原始列名**。
 *
 * 投影里 `id` 被改成 `CAST(id AS TEXT) AS id`，`ORDER BY id` 在两种方言里都优先
 * 解析成那个文本别名，数值序会变成字典序（`'9…'` 落在 `'101…'` 后面）。
 * 同一个坑在 `system-foundation` 与菜单读侧都踩过。
 */
const DEPT_ORDER_BY_ID_DESC = 'ORDER BY system_dept.id DESC'
const DEPT_ORDER_BY_SORT = 'ORDER BY system_dept.sort ASC, system_dept.id ASC'

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」，见 {@link DeptReadService.findPage}。 */
const NO_LIMIT = 2147483647

interface DeptRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly email: unknown
  readonly leaf_flag: unknown
  readonly name: unknown
  readonly phone: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly tenant_id: unknown
  readonly parent_id: unknown
  readonly leader_user_id: unknown
}

interface UserRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly avatar: unknown
  readonly detail_address: unknown
  readonly email: unknown
  readonly entry_date: unknown
  readonly id_card: unknown
  readonly login_date: unknown
  readonly login_ip: unknown
  readonly mobile: unknown
  readonly nation: unknown
  readonly native_place: unknown
  readonly nickname: unknown
  readonly realname: unknown
  readonly remark: unknown
  readonly sex: unknown
  readonly status: unknown
  readonly tenant_id: unknown
  readonly user_type: unknown
  readonly username: unknown
  readonly work_no: unknown
}

/** 六个 `SIMPLE_LIST` 别名 / `page` 共用的条件：全是字符串，解析在 service 里做。 */
export type DeptConditions = Readonly<Record<string, readonly string[]>>

/**
 * 行形状（`simple-list` 一族 / `page` / `get` / `POST list-by-condition`）。
 *
 * 可选属性用 `?` 而不是 `| null`：JVM 对 `null` 值是**整个键不出现**，
 * 用可选属性才能让「键缺失」进类型、让 `toEqual` 真的比得出差异。
 * 例外是 `parentId` / `personInChargeId`：它们恒在、值可为 `null`。
 */
export interface DeptView extends DeptHierarchyRow {
  readonly createTime: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly parent?: DeptParentView
  readonly personInCharge?: DeptPersonInCharge
  readonly personInChargeId: string | null
  readonly status_dictText: string
}

/** 父级的内联对象：`allScalarFields()`，不带它自己的 `parent` / `personInCharge`。 */
export interface DeptParentView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly status_dictText: string
}

/** 部门负责人：`SystemUser` 全标量减 `password`，`null` 即缺键。 */
export interface DeptPersonInCharge {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  readonly entryDate?: string
  readonly idCard?: string
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  readonly sex?: string
  readonly status: number
  readonly tenantId?: string
  readonly userType: number
  readonly username: string
  readonly workNo?: string
  readonly status_dictText: string
}

/** `tree` / `breadcrumb` 的节点：`parent` 是裸 id，另有 `children` / `childrenIds`。 */
export interface DeptTreeNode extends DeptHierarchyRow {
  readonly createTime: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  /** 裸外键值，原样输出（根节点是 `"0"`）；`parent_id` 为 `null` 时缺键。 */
  readonly parent?: string
  readonly children: readonly DeptTreeNode[]
  readonly childrenIds: readonly string[]
  readonly status_dictText: string
}

/** `/system/dept/breadcrumb` 的响应。`nodeId` 是**字符串**（实测 JVM 回 `"103"`）。 */
export interface DeptBreadcrumb {
  readonly nodeId: string
  readonly nodes: readonly DeptTreeNode[]
  readonly breadcrumbText: string
}

/** `/system/dept/page` 的响应：`total` 是字符串（Kotlin `PageResult.total: Long`）。 */
export interface DeptPage {
  readonly list: readonly DeptView[]
  readonly total: string
}

/**
 * 部门读侧。
 *
 * 所有查询都带租户过滤 `WHERE tenant_id = <visitTenantId>`：Kotlin
 * `PersistentCrudOperations.tenantCondition()` 与 `DepartmentServiceImpl.findAllBlocking()`
 * 都是这个判据。`visitTenantId` 为 `null`（匿名/无租户）时**不加**条件 ——
 * 与 Kotlin `?: return null` 一致，那种请求在鉴权层就已经 401 了。
 */
export class DeptReadService {
  constructor(private readonly db: MenuCatalogDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现。
   *
   * Kotlin `SIMPLE_LIST_PATHS` 是 `simple-list` / `list` / `list-all` /
   * `list-by-condition`(GET) / `list-simple` / `list-all-simple`，全部落到
   * `operations.simpleList(conditions)` —— 同一份实现、同一份形状。
   *
   * **没有 `ORDER BY`**（`simpleList` 的查询里只有 `where`），行序由数据库决定。
   * 182 实测六个别名逐字节相同（len 6321，id 升序），但那是 `water_treatment` 的
   * 物理顺序，不是契约 —— 不要「顺手」加排序来让它看起来一致。
   */
  async findSimpleList(
    conditions: DeptConditions = {},
    visitTenantId: number | null = null,
  ): Promise<readonly DeptView[]> {
    const { where, values } = deptParameterConditions(conditions, visitTenantId, this.db.dialect)
    const rows = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept${where}`,
      values,
    )
    return this.viewsOf(rows)
  }

  /**
   * `page`。
   *
   * 逐条对齐 `PersistentCrudOperations.page` 在 182 上的实测矩阵 —— **三个分支的顺序
   * 也是契约**，换顺序就换结果：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, 2147483647}` | 全量、`ORDER BY id DESC`，`total` = 行数；**无视 `pageNo`**（含 `pageNo=0`/负数） |
   * | 2 | 其余且 `pageNo <= 0` | `{list: [], total: "0"}`（空页，`total` 就是 0，不是全表数） |
   * | 3 | 其余且 `pageSize <= -2` | 400 `offset is too big` |
   * | 4 | `offset >= 总行数` | `{list: [], total: <真实总数>}` |
   *
   * 顺序的证据：`pageSize=0&pageNo=-5` 回 12 行（先命中 1），而 `pageSize=-2&pageNo=0`
   * 回 `{list: [], total: "0"}` 不报错（先命中 2）、`pageSize=-2&pageNo=1` 才是 400。
   * 若把 `pageSize < -1` 提到 `pageNo < 1` 前面，第二行就变成 400 了。
   *
   * `pageSize = 2147483647` 单独一支是因为 Jimmer 拿 `Int.MAX_VALUE` 表示「不限」：
   * 实测 `pageSize=2147483647&pageNo=2` 仍回第一页全量，而 `2147483646` 就是正常分页。
   *
   * **唯一的偏离**是第 3 支的文案：JVM 回 `offset is too big`（Jimmer 内部守卫的英文），
   * 这里回 400 `分页范围非法`，与 `system-foundation` / `system-runtime-crud` 的既有口径
   * 一致 —— 三个模块各回一种文案比偏离本身更难排查。台账已按「有意偏离」记账。
   */
  async findPage(
    pageNo: number,
    pageSize: number,
    conditions: DeptConditions = {},
    visitTenantId: number | null = null,
  ): Promise<DeptPage> {
    const { where, values } = deptParameterConditions(conditions, visitTenantId, this.db.dialect)
    if (pageSize === -1 || pageSize === 0 || pageSize === NO_LIMIT) {
      const rows = await this.rows(
        `SELECT ${DEPT_COLUMNS} FROM system_dept${where} ${DEPT_ORDER_BY_ID_DESC}`,
        values,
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
    const total = await this.count(where, values)
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      // 这一页不可能有数据，但 `total` 仍要真实：前端拿它算总页数。
      return { list: [], total }
    }
    const rows = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept${where} ${DEPT_ORDER_BY_ID_DESC} LIMIT ? OFFSET ?`,
      [...values, pageSize, offset],
    )
    return { list: await this.viewsOf(rows), total }
  }

  /**
   * `POST /system/dept/list-by-condition`。
   *
   * 走的是 `PersistentCrudOperations.listByCondition` → `buildCondition`（拿一个
   * 实体当条件），与 `page` / `simple-list` 的 `buildParameterCondition`（按
   * `queryFields` 拼条件）**不是同一条路径**。实测差异：
   *
   * - 字符串属性一律 `ilike '%value%'`（大小写不敏感、`%`/`_` 不转义），非字符串 `eq`；
   * - `createTime` / `updateTime` 参与过滤（`buildCondition` 不看 `queryFields`）；
   * - `parentId` / `personInChargeId` 是 id 视图别名，被 Jackson 解析成 id-only 关联后
   *   再由 `supportsEntityCondition()` 跳过 → **不起作用**（实测 `{"parentId":101}` 回全表）；
   * - 空体 / 空白体 / `null` → 无条件，`ORDER BY id DESC`。
   *
   * 请求体形状错误（数组、标量、坏 JSON）在路由层拦成 400；关联字段给了裸标量
   * （`{"parent": 101}`）也拦成 400 —— JVM 那里是 Jackson 的英文
   * `Cannot construct instance of …$Builder`，前端没有任何分支按它分类。
   */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
    visitTenantId: number | null = null,
  ): Promise<readonly DeptView[]> {
    const { conditions, values } = entityConditions(condition, this.db.dialect)
    const where = [...conditions]
    const params = [...values]
    if (visitTenantId !== null) {
      where.push('system_dept.tenant_id = ?')
      params.push(visitTenantId)
    }
    const clause = where.length === 0 ? '' : ` WHERE ${where.join(' AND ')}`
    const rows = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept${clause} ${DEPT_ORDER_BY_ID_DESC}`,
      params,
    )
    return this.viewsOf(rows)
  }

  /** `get?id=`：形状与 `list` 的行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string, visitTenantId: number | null = null): Promise<DeptView | null> {
    const where = visitTenantId === null
      ? 'system_dept.id = ?'
      : 'system_dept.id = ? AND system_dept.tenant_id = ?'
    const values = visitTenantId === null ? [id] : [id, visitTenantId]
    const rows = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept WHERE ${where} LIMIT 1`,
      values,
    )
    const [view] = await this.viewsOf(rows)
    return view ?? null
  }

  /**
   * `tree`。
   *
   * `keyword` 是**剪枝**不是过滤：命中的节点保留、它的祖先也保留，但不把祖先的
   * 其它子树带进来（实测 `keyword=研发` 回 3 个节点：100 → 101 → 103）。
   * 空白等于没给。
   */
  async findTree(
    keyword: string | null,
    visitTenantId: number | null = null,
  ): Promise<readonly DeptTreeNode[]> {
    const trimmed = keyword === null ? null : keyword.trim()
    const needle = trimmed !== null && trimmed.length > 0 ? trimmed : null
    const nodes = await this.treeRows(visitTenantId)
    return withDeptChildren(buildDeptTree(nodes, needle))
  }

  /** `breadcrumb`：根 → 叶，`children` 清空（于是 `leafFlag` 一律 `true`）。 */
  async findBreadcrumb(
    nodeId: string,
    visitTenantId: number | null = null,
  ): Promise<DeptBreadcrumb> {
    const nodes = await this.treeRows(visitTenantId)
    const breadcrumb = withDeptChildren(buildDeptBreadcrumb(nodes, nodeId))
    return {
      nodeId,
      nodes: breadcrumb,
      // Kotlin: `nodes.joinToString(" / ") { department -> department.name.orEmpty() }`。
      breadcrumbText: breadcrumb.map((node) => node.name ?? '').join(' / '),
    }
  }

  /**
   * 树 / 面包屑的数据源：`findAllBlocking()` 那一份（按 `sort ASC, id ASC`，不带负责人）。
   *
   * 字典翻译在这里就补上（`deptTreeRowOf` 收 `labels`），不留到上层：树节点会经过
   * `withChildren` 重建，重建只搬运已有字段，**不会再查一次字典** —— 那种设计会让
   * 「`tree` 的 `status_dictText` 是空串」成为一个只在改字段顺序时才暴露的缺陷。
   */
  private async treeRows(visitTenantId: number | null): Promise<readonly DeptTreeRow[]> {
    const where = visitTenantId === null ? '' : ' WHERE system_dept.tenant_id = ?'
    const values = visitTenantId === null ? [] : [visitTenantId]
    const rows = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept${where} ${DEPT_ORDER_BY_SORT}`,
      values,
    )
    if (rows.length === 0) {
      return []
    }
    const labels = await this.statusLabels()
    return rows.map((row) => deptTreeRowOf(row, labels))
  }

  /** 原始行 → 行形状（补 `status_dictText`、`parent` 对象、`personInCharge`）。 */
  private async viewsOf(rows: readonly DeptRow[]): Promise<readonly DeptView[]> {
    if (rows.length === 0) {
      return []
    }
    const labels = await this.statusLabels()
    const parents = await this.parentRows(rows)
    const charges = await this.personInChargeRows(rows)
    return rows.map((row) => {
      const parent = row.parent_id === null ? undefined : parents.get(String(row.parent_id))
      const charge = row.leader_user_id === null ? undefined : charges.get(String(row.leader_user_id))
      return deptViewOf(row, labels, parent, charge)
    })
  }

  /**
   * 父级行。
   *
   * 单独查一次而不是 JOIN：父级的形状是「标量 + 字典翻译」的**子集**，用 JOIN 会
   * 多出一列 `parent_*` 前缀映射，且同一父级会被重复取回。这里按需去重，一条
   * `IN` 拿到全部父级。
   *
   * 查不到（`parent_id = 0`、或指向已删除的部门）时父级为 `undefined`：
   * `parent` 键缺失、`parentId` 输出 `null` —— 这是 `AssociationIdPropertyWriter`
   * 的取值（`associated?.id`），也是 182 上 `parent_id = 0` 那行的实测结果。
   */
  private async parentRows(rows: readonly DeptRow[]): Promise<ReadonlyMap<string, DeptRow>> {
    const ids = [...new Set(rows.map((row) => row.parent_id).filter((id) => id !== null))]
      .map((id) => String(id))
    if (ids.length === 0) {
      return new Map()
    }
    const found = await this.rows(
      `SELECT ${DEPT_COLUMNS} FROM system_dept
       WHERE system_dept.id IN (${ids.map(() => '?').join(', ')})`,
      ids,
    )
    return new Map(found.map((row) => [String(row.id), row]))
  }

  /** 负责人行（`personInCharge`），同理一条 `IN`。 */
  private async personInChargeRows(
    rows: readonly DeptRow[],
  ): Promise<ReadonlyMap<string, DeptPersonInCharge>> {
    const ids = [...new Set(rows.map((row) => row.leader_user_id).filter((id) => id !== null))]
      .map((id) => String(id))
    if (ids.length === 0) {
      return new Map()
    }
    const labels = await this.statusLabels()
    const users = await this.rowsGeneric<UserRow>(
      `SELECT ${USER_COLUMNS} FROM system_users
       WHERE system_users.id IN (${ids.map(() => '?').join(', ')})`,
      ids,
    )
    return new Map(users.map((user) => [String(user.id), personInChargeOf(user, labels)]))
  }

  /**
   * `common_status` 的 `value → label`。
   *
   * 查 `system_dict_data` 的真实行而不是写死 `{0: 关闭, 1: 开启}`：用户可以在字典
   * 管理页改这两条文案，写死会让「改了字典但部门标签没变」。菜单读侧同一份判据。
   */
  private async statusLabels(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.rowsGeneric<{ value: unknown; label: unknown }>(
      `SELECT value, label FROM system_dict_data WHERE dict_type = ? AND deleted = 0`,
      [COMMON_STATUS_DICT],
    )
    return new Map(rows.map((row) => [String(row.value), String(row.label)]))
  }

  private async count(where: string, values: readonly unknown[]): Promise<string> {
    const rows = await this.rowsGeneric<{ total: unknown }>(
      `SELECT COUNT(*) AS total FROM system_dept${where}`,
      values,
    )
    const raw = rows[0]?.total
    // PostgreSQL 的 `COUNT(*)` 是 `int8`（驱动给字符串），sql.js 给 number。
    return raw === null || raw === undefined ? '0' : String(raw)
  }

  private rows(text: string, values: readonly unknown[] = []): Promise<DeptRow[]> {
    return this.rowsGeneric<DeptRow>(text, values)
  }

  private async rowsGeneric<R extends object>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<R[]> {
    const result = await this.db.query<R>(toDialectPlaceholders(this.db.dialect, text), values)
    return result.rows
  }
}

/** 树 / 面包屑节点在纯逻辑层的形状：标量 + 裸外键。 */
type DeptTreeRow = DeptHierarchyRow & Omit<DeptTreeNode, 'children' | 'childrenIds'>

export function deptTreeRowOf(
  row: DeptRow,
  labels: ReadonlyMap<string, string>,
): DeptTreeRow {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolOf(row.leaf_flag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenant_id)),
    // 裸外键：`withChildren` 重建后父级只剩外键值，`parent_id = 0` 也原样输出 `"0"`。
    ...optional('parent', optionalText(row.parent_id)),
    parentId: optionalText(row.parent_id) ?? null,
    // `tree` / `breadcrumb` 的 `status_dictText` 与 `list` 是同一份字典翻译：
    // 182 实测 `tree` 的每个节点都带 `"status_dictText":"开启"`（`113` 是 `"关闭"`），
    // 而 `breadcrumb` 的节点同样带。留成空串会让部门树的状态标签显示成空白。
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * 行形状。
 *
 * 键序见文件头：`id, createTime, updateTime, [email], leafFlag, name, [phone], sort,
 * status, [tenantId], [parent], [personInCharge], parentId, personInChargeId, status_dictText`。
 */
function deptViewOf(
  row: DeptRow,
  labels: ReadonlyMap<string, string>,
  parent: DeptRow | undefined,
  charge: DeptPersonInCharge | undefined,
): DeptView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolOf(row.leaf_flag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenant_id)),
    ...optional('parent', parent === undefined ? undefined : deptParentViewOf(parent, labels)),
    ...optional('personInCharge', charge),
    parentId: parent === undefined ? null : String(parent.id),
    personInChargeId: charge?.id ?? null,
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/** 父级的形状：与 `deptViewOf` 同一套标量，但没有 `parent` / `personInCharge*`。 */
function deptParentViewOf(row: DeptRow, labels: ReadonlyMap<string, string>): DeptParentView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolOf(row.leaf_flag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenant_id)),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/** 负责人的形状：`SystemUser` 全标量减 `password`，null 即缺键（字典翻译在末尾）。 */
function personInChargeOf(user: UserRow, labels: ReadonlyMap<string, string>): DeptPersonInCharge {
  const status = Number(user.status)
  return {
    id: String(user.id),
    createTime: dateTimeText(user.create_time) ?? '',
    ...optional('updateTime', dateTimeText(user.update_time)),
    ...optional('avatar', optionalText(user.avatar)),
    ...optional('detailAddress', optionalText(user.detail_address)),
    ...optional('email', optionalText(user.email)),
    ...optional('entryDate', dateText(user.entry_date)),
    ...optional('idCard', optionalText(user.id_card)),
    ...optional('loginDate', dateTimeText(user.login_date)),
    ...optional('loginIp', optionalText(user.login_ip)),
    ...optional('mobile', optionalText(user.mobile)),
    ...optional('nation', optionalText(user.nation)),
    ...optional('nativePlace', optionalText(user.native_place)),
    ...optional('nickname', optionalText(user.nickname)),
    ...optional('realname', optionalText(user.realname)),
    ...optional('remark', optionalText(user.remark)),
    ...optional('sex', optionalText(user.sex)),
    status,
    ...optional('tenantId', optionalText(user.tenant_id)),
    userType: Number(user.user_type),
    username: optionalText(user.username) ?? '',
    ...optional('workNo', optionalText(user.work_no)),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * 树 / 面包屑节点补 `children`、`childrenIds`，并覆写 `leafFlag`。
 *
 * 两件事都不能省：
 *
 * 1. **`leafFlag` 覆写成 `children.isEmpty()`**，不再用库里那一列。Kotlin 的
 *    `withChildren` 明确 `DraftObjects.set(leafFlag, children.isEmpty())`。这解释了
 *    两个实测现象：`breadcrumb` 的每个节点 `leafFlag` 都是 `true`（`withChildren(emptyList())`），
 *    而 `tree?keyword=` 剪枝后只剩一条链时，链上每个节点的 `leafFlag` 反映的是
 *    **剪枝后**有没有子节点。
 * 2. **`parent` 是裸 id 字符串**，不是 `list` 里那个内联对象；`parentId` 原值输出
 *    （根节点是 `"0"`，**不**归成 `null`）。
 *
 * 键序照抄 JVM：`…, [tenantId], parent, children, parentId, childrenIds, status_dictText`
 * —— `children` / `parentId` / `childrenIds` 夹在标量与字典翻译之间。
 */
function withDeptChildren(
  nodes: readonly DeptHierarchyNode<DeptTreeRow>[],
): readonly DeptTreeNode[] {
  return nodes.map((node) => {
    const children = withDeptChildren(node.children)
    return {
      id: node.id,
      createTime: node.createTime,
      ...optional('updateTime', node.updateTime),
      ...optional('email', node.email),
      leafFlag: children.length === 0,
      ...optional('name', node.name),
      ...optional('phone', node.phone),
      ...optional('sort', node.sort),
      status: node.status,
      ...optional('tenantId', node.tenantId),
      ...optional('parent', node.parent),
      children,
      parentId: node.parentId,
      childrenIds: children.map((child) => child.id),
      status_dictText: node.status_dictText,
    }
  })
}

/**
 * `queryFields` 声明的八个条件（`page` / 六个别名共用）。
 *
 * 运算符来自契约 `MODEL:systemDept`，不是猜的：
 *
 * | 参数 | 运算符 | 实测 |
 * | --- | --- | --- |
 * | `email` | EQ | `ry@qq.com` 回 10 行、`ry@qq` 回 0 行（**不是** LIKE） |
 * | `leafFlag` | EQ bool | `true`/`false` 认，`1`/`TRUE` 是 400 |
 * | `name` | LIKE(ANYWHERE) | `部` 回 9 行、`部_` 回 9 行、`%` 回 12 行（通配符不转义） |
 * | `parentId` | EQ long（id 视图） | `101` 回 6 行；`abc` → 400 `请求参数 id 格式错误` |
 * | `personInChargeId` | EQ long（id 视图） | `1` 回 4 行；`abc` → 同上（文案是 `id`） |
 * | `phone` | EQ | `15888888888` 回 10 行、`1588888888` 回 0 行 |
 * | `sort` | EQ int | `1` 回 3 行 |
 * | `status` | EQ int | `0` 回 2 行；`9` 回 0 行（不报错，与菜单的「只能是 0 或 1」不同） |
 *
 * 三处边界同样来自实测：
 * - `values()` 先按逗号切、trim、**丢空段**，再取第一个 —— `?status=0,1` 只按 `0`
 *   过滤、`?status=` 与 `?status=%20` 等于没给、`?status=,0` 与 `?status=0,,` 都按 `0`；
 * - `?status[]=0` 也是 `0`（Kotlin 先查 `name` 再查 `name[]`）；
 * - 重复键取第一个（`?status=0&status=1` 按 `0`），与委托参数的「重复即 400」不同。
 */
const DEPT_QUERY_FIELDS: readonly {
  readonly parameter: string
  readonly column: string
  readonly kind: 'text' | 'int' | 'long' | 'boolean' | 'like'
  /** 转换失败时的文案参数名；id 视图别名在 JVM 上报的是目标主键名 `id`。 */
  readonly errorName: string
}[] = [
  { parameter: 'email', column: 'system_dept.email', kind: 'text', errorName: 'email' },
  { parameter: 'leafFlag', column: 'system_dept.leaf_flag', kind: 'boolean', errorName: 'leafFlag' },
  { parameter: 'name', column: 'system_dept.name', kind: 'like', errorName: 'name' },
  { parameter: 'parentId', column: 'system_dept.parent_id', kind: 'long', errorName: 'id' },
  {
    parameter: 'personInChargeId',
    column: 'system_dept.leader_user_id',
    kind: 'long',
    errorName: 'id',
  },
  { parameter: 'phone', column: 'system_dept.phone', kind: 'text', errorName: 'phone' },
  { parameter: 'sort', column: 'system_dept.sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', column: 'system_dept.status', kind: 'int', errorName: 'status' },
]

/**
 * `page` / `simple-list` 的条件 SQL。
 *
 * `sort` 与 `status` 的顺序就是 `queryFields` 的顺序：两个都非法时先报 `sort`
 * （实测 `?sort=abc&status=abc` 与 `?status=abc&sort=abc` 都回 `请求参数 sort 格式错误`）。
 */
function deptParameterConditions(
  conditions: DeptConditions,
  visitTenantId: number | null,
  dialect: string,
): { readonly where: string; readonly values: readonly unknown[] } {
  const clauses: string[] = []
  const values: unknown[] = []
  for (const field of DEPT_QUERY_FIELDS) {
    const first = valuesOf(conditions, field.parameter)[0]
    if (first === undefined) {
      continue
    }
    switch (field.kind) {
      case 'text':
        clauses.push(`${field.column} = ?`)
        values.push(first)
        break
      case 'like':
        // `ilike(value, LikeMode.ANYWHERE)`：大小写不敏感、两侧加 `%`、**不转义** `%`/`_`。
        clauses.push(likeClause(field.column, dialect))
        values.push(`%${first}%`)
        break
      case 'int':
        clauses.push(`${field.column} = ?`)
        values.push(int32Of(first, field.errorName))
        break
      case 'long':
        clauses.push(`${field.column} = ?`)
        values.push(int64Of(first, field.errorName))
        break
      case 'boolean':
        clauses.push(`${field.column} = ?`)
        values.push(strictBooleanOf(first, field.errorName))
        break
    }
  }
  if (visitTenantId !== null) {
    clauses.push('system_dept.tenant_id = ?')
    values.push(visitTenantId)
  }
  return { where: clauses.length === 0 ? '' : ` WHERE ${clauses.join(' AND ')}`, values }
}

/**
 * Kotlin `CrudQueryPredicates.values(name)`：先 `name` 再 `name[]`，
 * 每条按逗号切、`trim`、丢掉空段；最终取第一个。
 */
function valuesOf(conditions: DeptConditions, name: string): readonly string[] {
  const raw = conditions[name] ?? conditions[`${name}[]`] ?? []
  return raw
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

/** `Int` 的 `convertTo`：只认十进制整数，越界与小数都是 400。 */
function int32Of(value: string, errorName: string): number {
  if (!INTEGER_TEXT.test(value)) {
    throw platformError('validation', `请求参数 ${errorName} 格式错误`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < -2147483648 || parsed > 2147483647) {
    throw platformError('validation', `请求参数 ${errorName} 格式错误`)
  }
  return parsed
}

/** `Long` 的 `convertTo`：64 位范围，走字符串不经过 `Number`（19 位主键会丢精度）。 */
function int64Of(value: string, errorName: string): string {
  if (!INTEGER_TEXT.test(value)) {
    throw platformError('validation', `请求参数 ${errorName} 格式错误`)
  }
  const parsed = BigInt(value)
  if (parsed < -(2n ** 63n) || parsed > 2n ** 63n - 1n) {
    throw platformError('validation', `请求参数 ${errorName} 格式错误`)
  }
  return parsed.toString()
}

/** `Boolean.toBooleanStrict()`：只认小写 `true` / `false`（`1`、`TRUE` 都是 400）。 */
function strictBooleanOf(value: string, errorName: string): boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  throw platformError('validation', `请求参数 ${errorName} 格式错误`)
}

const INTEGER_TEXT = /^[+-]?\d+$/

/**
 * 大小写不敏感的 `%value%` 匹配。
 *
 * PostgreSQL 用 `ILIKE`，sql.js 用 `LOWER(x) LIKE LOWER(?)`（sql.js 没有 ILIKE）。
 * **两种方言都写显式 `ESCAPE '\'`**：PostgreSQL 的默认转义符本来就是反斜杠，
 * 写出来是让 sql.js 与它对齐。模式里的 `%` / `_` **不转义**（实测 `?name=%`
 * 回全部 12 行、`?name=部_` 回 9 行），那是既有行为，转义等于换语义。
 *
 * 单层 `ESCAPE '\'` 而不是双层：双层在 sql.js 直接报错。
 */
function likeClause(column: string, dialect: string): string {
  return dialect === 'postgres'
    ? `${column} ILIKE ? ESCAPE '\\'`
    : `LOWER(${column}) LIKE LOWER(?) ESCAPE '\\'`
}

/**
 * `POST list-by-condition` 的实体条件（`buildCondition`）。
 *
 * 与 `page` / 六个别名的 `buildParameterCondition` **不是同一条路径**：那边按契约
 * `queryFields` 拼条件，这里拿一个实体当条件。三条可观测差异（182 实测）：
 *
 * - 字符串属性一律 `ilike '%value%'`（大小写不敏感、`%`/`_` 不转义、**不 trim**：
 *   `{"name":"部 "}` 与 `{"name":"  部"}` 都是 0 行），非字符串属性 `eq`；
 * - `createTime` / `updateTime` **参与过滤**（`buildCondition` 不看 `queryFields`）；
 * - `parentId` / `personInChargeId` 是 id 视图别名，读成 id-only 关联后由
 *   `supportsEntityCondition()` 跳过 —— **不起作用，但类型错误仍然 400**。
 *
 * 关联（`parent` / `personInCharge` / `updater` / `creator`）与集合（`children` /
 * `childrenIds`）同样被 `supportsEntityCondition()` 排除，提交了也不过滤；
 * 未知属性静默忽略（JVM 的 `FAIL_ON_UNKNOWN_PROPERTIES` 是关的，`{"deptName":"x"}`
 * 回全表）。
 *
 * ## 类型判据来自实测，不是「看起来合理」
 *
 * Jackson 的标量强转既有 `ALLOW_COERCION_OF_SCALARS`（数字/布尔读成字符串）也有
 * 一堆边界，逐条钉住的都是**真会改变行数**的：
 *
 * - 字符串 `"null"`（可带空白）在整型/布尔上等于「没提交」（`{"status":"null"}` → 12 行），
 *   但在字符串属性上是**字面量**（`{"email":"null"}` → 0 行）；大小写敏感
 *   （`"NULL"` → 400）。
 * - 布尔字符串只认 `true/True/TRUE` 与 `false/False/FALSE`（`"tRue"` → 400），
 *   数字只认整数值（`0` 假、`2`/`-1` 真、`1.5` → 400）。
 * - 浮点 JSON 数字对整型/布尔/长整型**截断**（`{"status":0.5}` 按 0、`{"id":100.9}` 按 100），
 *   但浮点对布尔是 400 —— 两者不是同一个开关。
 * - `createTime` 认两种格式：平台格式 `yyyy-MM-dd HH:mm:ss`（**不接受小数秒**）与
 *   ISO（`T` 分隔、可省秒、小数最多 9 位）。空白会被 trim。
 *
 * ## 三处有意偏离：把英文 Jackson 栈换成既有中文文案
 *
 * 前端没有任何分支按那串英文分类，而「400 但看不懂」比「400 且指出字段」更难排查。
 * 偏差只在**文案**，判定为 400 的输入集合与 JVM 一致（除最后一条）：
 *
 * - 关联字段给裸标量或数组（`{"parent": 101}` / `{"parent": []}`）→
 *   `请求参数 parent 格式错误`；JVM 是 `Cannot construct instance of …SystemDeptDraft$Builder`。
 * - `{"status": true}` 这类类型不匹配 → `请求参数 status 格式错误`；
 *   JVM 是 `Cannot deserialize value of type java.lang.Integer from Boolean`。
 * - **关联对象内部不做深层校验**（已知边界）：`{"parent":{"sort":"x"}}` 在 JVM 上是 400，
 *   这里放过。理由是那一层过滤本来就被 `supportsEntityCondition()` 丢掉 —— 两种结果
 *   都是「这个字段不影响查询」，为一个不起作用的字段复刻 Jackson 的嵌套反序列化
 *   等于把英文类型系统搬进 TS，却换不来任何用户可观察正确性。
 */
function entityConditions(
  condition: Readonly<Record<string, unknown>>,
  dialect: string,
): { readonly conditions: readonly string[]; readonly values: readonly unknown[] } {
  const clauses: string[] = []
  const values: unknown[] = []
  for (const [name, raw] of Object.entries(condition)) {
    if (raw === null || raw === undefined) {
      continue
    }
    const scalar = ENTITY_SCALARS[name]
    if (scalar !== undefined) {
      const predicate = entityScalarPredicate(scalar, name, raw, dialect)
      if (predicate !== null) {
        clauses.push(predicate.sql)
        values.push(predicate.value)
      }
      continue
    }
    const ignored = ENTITY_IGNORED[name]
    if (ignored !== undefined) {
      assertIgnoredShape(ignored, name, raw)
    }
  }
  return { conditions: clauses, values }
}

/** 一条标量条件；`null` 表示这个字段按「没提交」处理。 */
interface EntityPredicate {
  readonly sql: string
  readonly value: unknown
}

function entityScalarPredicate(
  scalar: EntityScalar,
  name: string,
  raw: unknown,
  dialect: string,
): EntityPredicate | null {
  switch (scalar.kind) {
    case 'text': {
      const text = textOf(raw) ?? invalidParameter(name)
      // `value.isBlank()` 在 Kotlin 侧就是「不参与查询」；空串与全空白都走这支。
      if (text.trim().length === 0) {
        return null
      }
      return { sql: likeClause(scalar.column, dialect), value: `%${text}%` }
    }
    case 'int':
    case 'long': {
      const coerced = coerceIntegerText(raw, scalar.kind === 'int' ? 32 : 64)
      if (coerced.kind === 'absent') {
        return null
      }
      const value = coerced.kind === 'value' ? coerced.text : invalidParameter(name)
      return { sql: `${scalar.column} = ?`, value }
    }
    case 'boolean': {
      const coerced = coerceBoolean(raw)
      if (coerced.kind === 'absent') {
        return null
      }
      const value = coerced.kind === 'value' ? coerced.value : invalidParameter(name)
      return { sql: `${scalar.column} = ?`, value }
    }
    case 'datetime': {
      const value = coerceDateTime(raw) ?? invalidParameter(name)
      return { sql: `${scalar.column} = ?`, value }
    }
  }
}

/**
 * 抛「参数格式错误」并返回 `never`。
 *
 * 写成独立函数声明而不是 `const invalid = (): never => …`：`never` 返回值的控制流
 * 收窄只对**带显式类型标注的声明**生效，用箭头函数常量得再补一层标注才等价 ——
 * 少那一层时 `const text = textOf(raw)` 不会被收窄成 `string`，后面每个用法都要
 * `as string`，把一个编译期保证变成手写断言。
 */
function invalidParameter(name: string): never {
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}

/** 整型标量的三种结局：有值 / 等于没提交（字面量 `"null"`）/ 格式错误。 */
type IntegerCoercion =
  | { readonly kind: 'value'; readonly text: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid' }

/**
 * 整型强转（`int` / `long` 共用）。
 *
 * 规范成十进制字符串而不是 `number`：`Long` 主键会越过 2^53，走 `Number` 就丢精度。
 * 二进制位宽只影响范围判断。
 */
function coerceIntegerText(raw: unknown, bits: 32 | 64): IntegerCoercion {
  const min = bits === 32 ? -(2n ** 31n) : -(2n ** 63n)
  const max = bits === 32 ? 2n ** 31n - 1n : 2n ** 63n - 1n
  const bounded = (parsed: bigint): IntegerCoercion =>
    parsed < min || parsed > max ? { kind: 'invalid' } : { kind: 'value', text: parsed.toString() }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { kind: 'invalid' }
    }
    // `ACCEPT_FLOAT_AS_INT`：`0.5` 截成 `0`、`100.9` 截成 `100`。
    const truncated = Math.trunc(raw)
    if (!Number.isSafeInteger(truncated)) {
      return { kind: 'invalid' }
    }
    return bounded(BigInt(truncated))
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    // 大小写敏感的 `"null"`：Jackson 把它当 `null`，于是整型属性等于没提交。
    if (text.length === 0 || text === 'null') {
      return { kind: 'absent' }
    }
    // 字符串里的 `"1.5"` **不截断**（`ACCEPT_FLOAT_AS_INT` 只管 JSON 数字）。
    if (!INTEGER_TEXT.test(text)) {
      return { kind: 'invalid' }
    }
    return bounded(BigInt(text))
  }
  return { kind: 'invalid' }
}

/** 布尔标量的三种结局；与整型同形。 */
type BooleanCoercion =
  | { readonly kind: 'value'; readonly value: boolean }
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid' }

/**
 * 布尔强转。
 *
 * 字符串只认 `true/True/TRUE` 与 `false/False/FALSE`（Jackson 的
 * `BooleanDeserializer` 就是这三个字面量，`"tRue"` 是 400），并要求 trim。
 * 数字只认**整数值**：`1`/`2`/`-1` 为真、`0` 为假，`1.5` 是 400 —— 真库实测
 * `{"leafFlag":2}` 回 9 行（全部叶子）、`{"leafFlag":1.5}` 是 400。
 */
function coerceBoolean(raw: unknown): BooleanCoercion {
  if (typeof raw === 'boolean') {
    return { kind: 'value', value: raw }
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { kind: 'invalid' }
    }
    return { kind: 'value', value: raw !== 0 }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text.length === 0 || text === 'null') {
      return { kind: 'absent' }
    }
    if (text === 'true' || text === 'True' || text === 'TRUE') {
      return { kind: 'value', value: true }
    }
    if (text === 'false' || text === 'False' || text === 'FALSE') {
      return { kind: 'value', value: false }
    }
    return { kind: 'invalid' }
  }
  return { kind: 'invalid' }
}

/**
 * `buildCondition` 会真正参与过滤的标量属性 —— 也就是 `supportsEntityCondition()`
 * （`!isTransient && !isFormula && !isView && !category.isList && !isAssociation`）
 * 之后剩下的那批。
 *
 * 由 `SystemDept` 的列集合与实测交叉确认：`updater` / `creator` / `parent` /
 * `personInCharge`（关联）、`children` / `childrenIds`（集合）**不在**这里，
 * 它们走 {@link ENTITY_IGNORED}。
 */
const ENTITY_SCALARS: Readonly<Record<string, EntityScalar>> = {
  createTime: { column: 'system_dept.create_time', kind: 'datetime' },
  email: { column: 'system_dept.email', kind: 'text' },
  id: { column: 'system_dept.id', kind: 'long' },
  leafFlag: { column: 'system_dept.leaf_flag', kind: 'boolean' },
  name: { column: 'system_dept.name', kind: 'text' },
  phone: { column: 'system_dept.phone', kind: 'text' },
  sort: { column: 'system_dept.sort', kind: 'int' },
  status: { column: 'system_dept.status', kind: 'int' },
  tenantId: { column: 'system_dept.tenant_id', kind: 'long' },
  updateTime: { column: 'system_dept.update_time', kind: 'datetime' },
}

/** 一条实体标量条件；`kind` 决定运算符（`text` → `ilike`，其余 `eq`）。 */
interface EntityScalar {
  readonly column: string
  readonly kind: 'text' | 'int' | 'long' | 'boolean' | 'datetime'
}

/**
 * 提交了也不过滤的键 —— 但**形状错了仍是 400**。
 *
 * 三类来源不同，结果相同（都不进 `WHERE`）：
 * - `association`：`parent` / `personInCharge` / `updater` / `creator` 是实体关联，
 *   `supportsEntityCondition()` 排除。允许对象与 `null`（那是合法形状），
 *   裸标量 / 数组是 400 —— JVM 上 Jackson 连构造都失败。
 * - `list`：`children` / `childrenIds` 是集合，同理。允许数组与 `null`。
 * - `long`：`parentId` / `personInChargeId` 是 `@IdView` 别名，由
 *   `AssociationIdProblemHandler` 读成 id-only 关联，随后被同一判据跳过。
 *   净效果是「不起作用但类型错误仍会 400」（实测 `{"parentId":"abc"}` 是 400、
 *   `{"parentId":101}` 回全表）。
 */
const ENTITY_IGNORED: Readonly<Record<string, 'long' | 'association' | 'list'>> = {
  parentId: 'long',
  personInChargeId: 'long',
  children: 'list',
  childrenIds: 'list',
  parent: 'association',
  personInCharge: 'association',
  updater: 'association',
  creator: 'association',
}

/** 不参与过滤的键的形状校验；形状合法就什么都不做。 */
function assertIgnoredShape(kind: 'long' | 'association' | 'list', name: string, raw: unknown): void {
  if (kind === 'long') {
    // 与参与过滤的整型同一套强转，只是结果被丢掉。
    if (coerceIntegerText(raw, 64).kind !== 'value') {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    return
  }
  if (kind === 'list') {
    if (Array.isArray(raw) || raw === null) {
      return
    }
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  // 关联：对象或 `null` 是合法形状（JVM 上会建成一个只带已知属性的 draft）。
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    return
  }
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}

/**
 * 标量 → 文本（Jackson 的 `ALLOW_COERCION_OF_SCALARS`：数字/布尔也读成字符串）。
 *
 * 对象/数组一律 `null`：JVM 那边是
 * `Cannot deserialize value of type java.lang.String from Object value`，调用方转成
 * 中文 400。**不 trim**：`{"name":"部 "}` 在真库上回 0 行，trim 掉就回 9 行 ——
 * 那是把「用户搜不到」变成「用户搜到了别的」。
 */
function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  return null
}

/**
 * 标量 → `LocalDateTime` 的 SQL 文本。
 *
 * 平台上这个属性有两个反序列化入口，接受的输入集合**不一样**（都实测过）：
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | `2021-01-05 17:03:47` | 平台格式，收 |
 * | `2021-01-05 17:03:47.0` / `.000` | **400**（平台格式的 `DateTimeFormatter` 不带小数） |
 * | `2021-01-05T17:03:47` / `t` 分隔 | ISO，收 |
 * | `2021-01-05T17:03` | ISO 省秒，收（回 0 行，秒按 0 比） |
 * | `2021-01-05T17:03:47.004693` | ISO 带小数，收；最多 9 位，10 位是 400 |
 * | `2021-01-05T17` / `2021-01-05` / 带 `Z`/偏移 | 400 |
 * | 前后空白 | 收（两侧都 `trim`） |
 *
 * 归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]` 再进 SQL：PostgreSQL 会按 `timestamp`
 * 解析，sql.js 按 TEXT 比字符串。**保留小数秒** —— 真库 `update_time` 有
 * `…19:54:00.004693`，实测不带小数就回 0 行。
 *
 * 平台格式那一支用 `[ T]` 也接受小写 `t`：实测 `2021-01-05t17:03:47` 收。
 */
function coerceDateTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  // 平台格式：`yyyy-MM-dd HH:mm:ss`，长度固定、无小数秒。
  const flat = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(text)
  if (flat !== null) {
    return `${flat[1]} ${flat[2]}`
  }
  // ISO：`T` 分隔、秒可省、小数最多 9 位。
  const iso = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?$/.exec(text)
  if (iso === null) {
    return null
  }
  const seconds = iso[3] ?? '00'
  // 去掉小数里的尾零：`…:47.000` 与 `…:47` 是同一时刻，统一成无小数才好比。
  const fraction = (iso[4] ?? '').replace(/0+$/, '')
  return `${iso[1]} ${iso[2]}:${seconds}${fraction.length === 0 ? '' : `.${fraction}`}`
}

/**
 * `undefined` → 不产生键；有值 → `{ [key]: value }`。
 *
 * 直接写 `...(value === null ? {} : { field: value })` 会对同一个取值求值两次，
 * 十几个可选列展开下来既难读又容易漏一处判断。
 *
 * 返回类型必须是 `{ [P in K]?: V }` 这种**映射类型的可选属性**，不能写成
 * `Record<K, V> | Record<string, never>`：十几处展开叠起来会让 TS 把每个展开点
 * 的联合成员做笛卡尔积，`personInChargeOf` 的 22 个字段直接撞上
 * TS2590「union type is too complex to represent」。映射类型只有一份形状。
 */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

function optionalText(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

function optionalInt(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
}

/** PostgreSQL 给布尔，sql.js 给 0/1。 */
function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  const text = String(value).trim().toLowerCase()
  return text === 't' || text === 'true' || text === '1'
}

/**
 * 时间列 → `yyyy-MM-dd HH:mm:ss`。
 *
 * 两种方言的形状不同：sql.js 的 `TIMESTAMP` 是 TEXT（原样本地时间字符串），
 * PostgreSQL 的 `timestamp without time zone` 被 `pg` 解析成 `Date`（按**本地**
 * 时区解释字面量）。用本地 getter 取回墙钟时间才能与原值对上 ——
 * 平台 Jackson 的格式化器与前端 `format-time` 都按这个 pattern。
 */
function dateTimeText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number): string => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  // sql.js 的 TEXT 可能带毫秒；Kotlin 侧是 `yyyy-MM-dd HH:mm:ss`，截到秒。
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}

/** `LocalDate` 列（`entry_date`）→ `yyyy-MM-dd`。 */
function dateText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number): string => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value))
  return match === null ? String(value) : match[1] ?? String(value)
}
