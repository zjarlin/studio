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
import {
  type EntityConditionSpec,
  type EntityScalar,
  entityConditions,
  parameterConditions,
  type ParameterConditions,
  type QueryFieldSpec,
} from './legacy-conditions.ts'
import {
  boolOf,
  dateTimeText,
  optional,
  optionalInt,
  optionalText,
} from './legacy-rows.ts'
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

/**
 * 六个 `SIMPLE_LIST` 别名 / `page` 共用的条件：全是字符串，解析在 service 里做。
 *
 * 就是 `legacy-conditions.ts` 的 {@link ParameterConditions}，起个别名只为读起来贴合部门。
 */
export type DeptConditions = ParameterConditions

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
    const { where, values } = parameterConditions(
      conditions,
      DEPT_QUERY_FIELDS,
      visitTenantId,
      this.db.dialect,
      'system_dept.tenant_id',
    )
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
    const { where, values } = parameterConditions(
      conditions,
      DEPT_QUERY_FIELDS,
      visitTenantId,
      this.db.dialect,
      'system_dept.tenant_id',
    )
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
    const { conditions, values } = entityConditions(condition, DEPT_ENTITY_SPEC, this.db.dialect)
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
const DEPT_QUERY_FIELDS: readonly QueryFieldSpec[] = [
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

/** 部门这张表的完整 `buildCondition` 判据表。 */
const DEPT_ENTITY_SPEC: EntityConditionSpec = {
  scalars: ENTITY_SCALARS,
  ignored: {
    parentId: 'long',
    personInChargeId: 'long',
    children: 'associationlist',
    childrenIds: 'longlist',
    parent: 'association',
    personInCharge: 'association',
    updater: 'association',
    creator: 'association',
  },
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
