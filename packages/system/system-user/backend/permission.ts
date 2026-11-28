/**
 * `/system/permission` 五条：角色-菜单授权、角色数据范围、用户-角色授权。
 *
 * 对应 Kotlin `PermissionController` + `PermissionServiceImpl`（全文见
 * `studio/lib/system/user/src/main/kotlin/site/addzero/biz/system/user/`）。
 *
 * | 端点 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | `GET list-role-menus?roleId=` | `findRoleMenuIds` | {@link PermissionService.listRoleMenuIds} |
 * | `POST assign-role-menu` | `assignRoleMenus` | {@link PermissionService.assignRoleMenus} |
 * | `POST assign-role-data-scope` | `assignRoleDataScope` | {@link PermissionService.assignRoleDataScope} |
 * | `GET list-user-roles?userId=` | `findUserRoleIds` | {@link PermissionService.listUserRoleIds} |
 * | `POST assign-user-role` | `assignUserRoles` | {@link PermissionService.assignUserRoles} |
 *
 * 本文件里每一条判据都来自 182 真容器（`okm252` 的 JVM `:48095` / 库
 * `wt_user_probe`，2026-12-07）的实测，不是从源码推的 —— 凡「直觉上应该更合理」
 * 的地方都显式写了为什么不改：迁移的判据是「同一请求两端同结果」。
 *
 * ## 一、读侧返回的是 `HashSet<Long>` 的**遍历序**，不是升序
 *
 * Kotlin 的返回类型是 `Set<Long>`，Jimmer 从关联里取出来装进 `HashSet`，
 * 序列化按 `HashSet` 的迭代序写出。实测 `roleId=155` 的 37 个编号是
 * `["4032","4033",…,"4031"]` —— 既不升序也不是插入序。
 *
 * 顺序的**输入**是 `role_menu_mapping` / `system_user_role` 的**原始行序**
 * （Kotlin 那条关联查询没有 `ORDER BY`），三条实测钉住：
 *
 * 1. 把 `role 155` 的 37 行按**倒序**重插入（`ctid` 变成倒序）后，
 *    `list-role-menus` 的响应**一个字节都没变** —— 因为 `HashSet` 的桶号只由
 *    哈希决定，倒序只改变同桶内的相对顺序，而这 37 个编号两两不同桶。
 * 2. `roleId=2` 的 204 条在容量 512 下有同桶碰撞（`2083` / `1059` 落同一桶），
 *    此时响应里是 `2083,1059`，与**边表行序**推出的顺序一致，与菜单堆序不一致
 *    —— 同桶内按插入序这条因此被实测确认。
 * 3. 同桶小样本（`[16,32]` 与 `[32,16]`，扩散后都落 0 号桶）两次提交的响应
 *    分别是 `["16","32"]` 与 `["32","16"]`，**跟着插入顺序走**。
 *
 * 所以读侧照抄：一条 `IN` 取边表（**不带 `ORDER BY`**）→ `javaHashSetOrder`。
 * 千万不要「顺手排个序」：那会让 `role 155` 的 37 条与 `role 2` 的 204 条
 * 全部与 JVM 分叉，而页面上看不出来（多选框不在乎顺序）。
 *
 * ## 一之补：两种方言给的行序**不同**，而这里故意不消除这个差别
 *
 * 「不带 `ORDER BY`」在两种存储上不是同一件事：
 *
 * | 方言 | `SELECT menu_id FROM role_menu_mapping WHERE role_id = ?` 的行序 |
 * | --- | --- |
 * | PostgreSQL 15 | 物理堆序（`ctid` 序）—— 插入序，实测 |
 * | sql.js / SQLite | **主键索引序**（`(role_id, menu_id)` 的 `INTEGER` 序）—— 升序 |
 *
 * 实测（同一份「插入序 = `4000,4032,4033,9000000000020,…`」的数据）：
 * PG 回 `4000,4032,4033,…`；sql.js 回 `100,4000,4031,4032,…`（升序）。
 * 根因是 SQLite 的 `INTEGER PRIMARY KEY` 是 rowid 别名之外，复合主键表在建索引后
 * 走覆盖索引扫描就按索引序返回，而 PG 在没有 `ORDER BY` 时给堆序。
 *
 * 这不影响正确性，因为 `javaHashSetOrder` 的**桶号只由哈希决定**，只有同桶内
 * 才看得出行序差别 —— 而 `role 155` 的 37 条两两不同桶（所以倒序插入后响应
 * 一个字节都没变，见 §一第 1 条实测）。`role 2` 的 204 条有同桶对
 * （`2083` / `1059`），那里的顺序因此**方言相关**，本仓不消除它：
 *
 * - 生产与 JVM 对拍跑在 PostgreSQL 上，两端行序同源，结果逐字节相同；
 * - sql.js 只服务单元用例，用例里断言的是「桶号序」与「204 条都回来了」，
 *   不断言那对同桶元素的相对位置；
 * - 想消除它就要加 `ORDER BY`，而那会让 PG 侧**立刻**与 JVM 分叉 ——
 *   用一个真实的错换一个假的一致，不值得。
 *
 * 台账（`migration-ledger.md`）按「已知方言差异，生产路径无影响」记录这一条。
 *
 * ## 二、写侧先按 `HashSet` 序**插入**，所以「原样提交」是幂等的
 *
 * Kotlin 收 `menuIds: Set<Long>`（Jackson 反序列化成 `HashSet`），
 * Jimmer 按它的迭代序逐条 `INSERT`。于是落库顺序 = `javaHashSetOrder(提交序)`。
 * 实测 `[65537,131073,1]` 落库 `ctid` 序是 `65537,1,131073`
 * （= `javaHashSetOrder` 的输出，不是提交序、也不是升序）。
 *
 * 这条的直接后果是**「读回来再原样提交」不会改变任何东西** —— 读侧的输入
 * （落库行序）本身就是 `HashSet` 序，再过一次 `javaHashSetOrder` 是幂等的。
 * 本仓 `role-write.ts` 的 `dataScopeDeptIds` 早就这么写了，这里是同一口径。
 *
 * ## 三、`assign-role-menu` 是**全删全插**，不是差集
 *
 * Kotlin 用 `SaveMode.UPDATE_ONLY` + `AssociatedSaveMode.REPLACE`，实测语义是
 * 「先把该角色的 `role_menu_mapping` 删空，再按提交集合插入」。所以：
 *
 * | 提交 | 落库 |
 * | --- | --- |
 * | `{"roleId":155,"menuIds":[4032]}`（原有 37 条） | 只剩 `4032` |
 * | `{"roleId":155,"menuIds":[4032,4033]}` | 只剩 `4032,4033` |
 * | `{"roleId":155}`（**缺 `menuIds`**） | **清空**（缺键 = 空集合 = 全删） |
 * | `{"roleId":155,"menuIds":[4032,4032]}` | 一条 `4032`（`Set` 去重） |
 * | `{"roleId":155,"menuIds":[999999]}`（菜单不存在） | **照插**（见第四节） |
 *
 * 「缺键 = 清空」是最容易写错的一条：它把「前端漏传一个字段」变成
 * 「一键清空该角色的全部菜单权限」。JVM 就是这样（`menuIds` 在 DTO 里是
 * `NON_NULL` 且 `defaultValue = EMPTY_SET`），照抄 —— 但要写在这里，
 * 因为它是**全文件最危险**的一格。
 *
 * ## 四、`role_menu_mapping` 不做**任何**外键校验
 *
 * 实测 `{"roleId":155,"menuIds":[999999]}` 回 `200 true` 且 `role_menu_mapping`
 * 里真有一行 `(155, 999999)`，而 `system_menu` 里没有 999999。`list-role-menus`
 * 也照原样把它读回来（它是直接从边表投影的，不 join 菜单表）。
 *
 * 对照：`/system/role/get?id=155` 的 `menus` 数组**只含存在的菜单**
 * （实测同一状态回 `menus:[{"id":"4000",…}]`、`menuIds:["4000"]`，777777 那一行
 * 被丢掉）—— 那一条走读侧的 `IN system_menu` 自然过滤。
 *
 * 所以本文件的两条读路径要分开：
 * - `listRoleMenuIds` 从**边表**投影（孤儿行保留，见 {@link PermissionService.listRoleMenuIds}）；
 * - `/system/role/get` 的 `menus` 走 `role-read.ts` 的 `IN` 查询（孤儿行消失）。
 *
 * 不要为了「一致」把前者改成 join，也不要给后者补孤儿行。
 *
 * ## 五、三个 `assign*` 都先 `findXxxRequired`（带租户），再动数据
 *
 * `findRoleRequired` / `findUserRequired` 是 `where(id eq X)` +
 * `callContextProvider.current.visitTenantId?.let { where(tenantId eq it) }`，
 * 查不到 → `BusinessException(ROLE_NOT_EXISTS / USER_NOT_EXISTS)`。
 * 部署上的后果：带 `tenant-id: 2002` 打一个别的租户的角色 id 回
 * `1002002000 角色不存在`，而**不带**租户头（超级管理员视角）能改到。
 * 实测 `tenant-id: 2003` 打 `list-role-menus?roleId=155` 回
 * `403 您无权访问该租户的数据` —— 那是**适配器**在更前面拦的（跨租户头），
 * 与这里的 `visitTenantId` 是两层，不要合并。
 *
 * `assign*` 还会刷新主行的 `update_time`（实测把 `role 155` 的
 * `update_time` 置成 `2000-01-01` 后调 `assign-role-menu`，它变成当前时刻；
 * 其余列一个都没动）。这条来自 `BaseUpdateTimeDraftInterceptor`：Jimmer 的
 * 任何一次 `save` 都写它，即使这次只改关联。
 *
 * ## 六、业务码是三个，400 是两个
 *
 * | 情形 | 结果 |
 * | --- | --- |
 * | 角色查不到（含 `roleId` 缺键 / `null` / `""` / `"null"`） | `1002002000 角色不存在`（HTTP 200） |
 * | 用户查不到（`assign-user-role` 的 `userId` 缺键） | `1002003003 用户不存在` ← **3003 不是 2003** |
 * | `assign-role-data-scope` 的 `dataScope` 为空 / `null` / `""` / `"null"` / 全空白 | `400 数据范围不能为空` |
 * | 请求体形状不对（含 `menuIds: null` / `menuIds: {}` / 元素 `null`） | `400 请求体缺失、格式错误或 Content-Type 不受支持` |
 *
 * `USER_NOT_EXISTS` 是 `1002003003` 而不是 `1002002003`：`UserConstants` 里
 * 2003 / 2004 是「角色还有菜单」/「角色还有用户」，用户那两个从 3000 起。
 * 实测 `assign-user-role {}` 回的就是 `1002003003`。
 *
 * ## 七、`assign-user-role` 的 `roleIds` 有**可见性校验**，`assign-role-menu` 没有
 *
 * `validateRolesRequired`：空集直接放过；非空则查「这些 id 里在本租户可见的有哪些」，
 * **集合不全等就 `角色不存在`**（实测 `{"userId":1,"roleIds":[999999]}` →
 * `1002002000 角色不存在`）。而 `assign-role-menu` 对 `menuIds` 一个校验都没有
 * （第四节）。这一处不对称是照抄 Kotlin，不要「顺手统一」。
 *
 * 另：`validateRolesRequired` 用 `valueIn roleIds` 查回来只选 `id`，**不做**
 * 「数量相等」这种偷懒判据 —— 集合相等才是 Kotlin 的判据（重复元素在 `Set` 里
 * 已经没了，所以两者在这里等价，但写成集合差更贴原文）。
 *
 * ## 八、`assign-role-data-scope` **不**碰关联，且 `dataScope` 没有取值域校验
 *
 * Kotlin 只 `setMode(UPDATE_ONLY)`（没有 `setAssociatedModeAll(REPLACE)`），
 * 所以它只写 `data_scope` / `data_scope_dept_ids` 两列。实测 `dataScope: 99` 与
 * `dataScope: 0` 都回 `200 true` 并原样落库 —— 契约里的 1..5 是**前端**的
 * 选项范围，服务端不校验。照抄，不要补枚举校验。
 *
 * `dataScopeDeptIds` **缺键**时落 `[]` 而不是保持原值（实测把一个有
 * `[100,101]` 的角色提交 `{"roleId":155,"dataScope":1}` 之后，两列变成
 * `1|[]`）—— 因为 DTO 里它是 `NON_NULL` + `EMPTY_SET` 默认值，Jimmer 写这一列。
 * 与 `assign-role-menu` 的「缺键 = 清空」同一个原因，但这里更隐蔽：
 * 那一列是 `@Serialized Set<Long>`，缺键没有「不动」这一支。
 */

import { platformError, type HttpContext, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type OrmSession,
} from '@zjarlin/grm-db/backend'
import {
  businessError,
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongStrict,
} from '@zjarlin/system-api/backend'
import { javaHashSetOrder, longSetLiteralOf } from '@zjarlin/entity-model/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

/** `UserConstants.ROLE_NOT_EXISTS`：角色查不到（含 `roleId` 缺键）。 */
const ROLE_NOT_EXISTS = 1002002000

/**
 * `UserConstants.USER_NOT_EXISTS`：用户查不到。
 *
 * **3003 不是 2003** —— `UserConstants` 里 2003 / 2004 属于角色
 * （「角色还有菜单」/「角色还有用户」），用户那两个从 3000 起。
 * 182 实测 `assign-user-role {}` 回的就是 `1002003003`。
 */
const USER_NOT_EXISTS = 1002003003

/** `system_role` / `system_users` / 两张边表的模型名（`db.queries()` 的口径）。 */
const ROLE_MODEL = 'SystemRole'
const USER_MODEL = 'SystemUser'
const ROLE_MENU_MODEL = 'RoleMenuMapping'
const USER_ROLE_MODEL = 'SystemUserRole'

/** 边表投影：两张都是「属主列 + 目标列」两列，编号列由描述符自动 cast 成文本。 */
const ROLE_MENU_PROPERTIES: readonly string[] = ['roleId', 'menuId']
const USER_ROLE_PROPERTIES: readonly string[] = ['userId', 'roleId']

/** 两张边表的一行（属性名，两列都是 `bigint` → 精确十进制字符串）。 */
interface RoleMenuRow {
  readonly roleId: unknown
  readonly menuId: unknown
}

interface UserRoleRow {
  readonly userId: unknown
  readonly roleId: unknown
}

/**
 * 本服务要的连接面。
 *
 * `queries` / `selects` 这组的池上版本只给**读**（`listRoleMenuIds` 这类从请求
 * 直接进来的、没有外层事务的调用）；`*In` 那组给三个 `assign*` 的事务内读写。
 *
 * 刻意**不**收 `modelNamed` / `writes` / `upserts`：
 * - 两张边表是复合主键，建不出 ts-grm 模型（`contract.ts` 的成员清单里记过），
 *   所以这里不可能也不需要 `save`；
 * - 主行只改 `update_time` 一列，走 `updates()` 就够 —— 引入 `save` 会让
 *   「REPLACE 语义」看起来像是可以交给 ORM 处理的（它不是，见文件头第三节）。
 */
export type PermissionDbConnection = Pick<
  Db,
  | 'queries'
  | 'queriesIn'
  | 'selects'
  | 'selectsIn'
  | 'insertsIn'
  | 'updatesIn'
  | 'deletesIn'
  | 'transaction'
>

/**
 * 三个 `assign*` 的请求体（Jackson 那一层的产物）。
 *
 * `undefined` 是「没给」，`null` 是「给了 null」—— 两者在业务码上是**不同**的
 * （`roleId` 缺键与 `roleId: null` 都是 `角色不存在`，但 `menuIds` 缺键是
 * 「清空」而 `menuIds: null` 是 400），所以解析层不折叠它们。
 */
interface RoleMenuCommand {
  readonly roleId: string | null | undefined
  /** `undefined` = 缺键（= 清空）；`null` 到不了这里（`Set` 非空，`null` 是 400）。 */
  readonly menuIds: readonly string[] | undefined
}

interface RoleDataScopeCommand {
  readonly roleId: string | null | undefined
  readonly dataScope: number | null | undefined
  readonly dataScopeDeptIds: readonly string[] | undefined
}

interface UserRoleCommand {
  readonly userId: string | null | undefined
  readonly roleIds: readonly string[] | undefined
}

@Single()
export class PermissionService {
  constructor(@inject(GRM_DB) private readonly db: PermissionDbConnection) {}

  /**
   * `GET /system/permission/list-role-menus?roleId=`。
   *
   * 先 `findRoleRequired`（租户过滤 + `角色不存在`），再从**边表**投影该角色的
   * `menuId` 集合并按 `HashSet` 的遍历序返回。
   *
   * ## 为什么不 join `system_menu`
   *
   * 孤儿授权行（指向不存在菜单的 `role_menu_mapping`）**要**出现在响应里：
   * 182 实测塞一行 `(155, 999999)` 之后 `list-role-menus` 回
   * `["999999"]`（`system_menu` 里没有 999999）。而 `/system/role/get` 的
   * `menus` 数组同时**看不到**它 —— 那一条走 `IN system_menu` 自然过滤。
   *
   * 两条读路径的差别是真实的，不要为了「一致」把这条改成 join：
   * `list-role-menus` 的语义是「这个角色被授了哪些菜单 id」，不是「哪些菜单长得出来」。
   *
   * ## 顺序
   *
   * 一条 `IN` + **不带 `ORDER BY`** → 行序由数据库给（PostgreSQL 上是
   * `role_menu_mapping` 的物理堆序，也就是 Kotlin 那条关联查询看到的顺序），
   * 再过 `javaHashSetOrder`。文件头第一节的三条实测钉住了这一步。
   */
  async listRoleMenuIds(context: HttpContext, roleId: string): Promise<readonly string[]> {
    const tenantId = visitTenantIdOf(context)
    await this.requireRole(roleId, tenantId)
    const mappings = await this.db
      .selects<RoleMenuRow>(ROLE_MENU_MODEL, ROLE_MENU_PROPERTIES)
      .where({ roleId })
    return orderedIds(mappings.map((row) => String(row.menuId)))
  }

  /**
   * `POST /system/permission/assign-role-menu`。
   *
   * `REPLACE` 语义：删空该角色的 `role_menu_mapping` → 按 `HashSet` 序逐条插入。
   *
   * 删用一条 `where({ roleId })`（不是 `whereIn('menuId', 旧的差集)`）：
   * Kotlin 的 `AssociatedSaveMode.REPLACE` 就是「整组替换」，而差集写法在
   * 孤儿行存在时会留下痕迹 —— 实测把 37 条换成 1 条之后库里只剩那 1 条，
   * 中间那 36 条与孤儿行都该消失。
   *
   * 插入用 `insertsIn(...).values(...)` 的**一条多值 INSERT**：单角色最多 204 条
   * （`role 2` 实测），逐条往返在远端库上是 204 个 RTT。
   *
   * `menuIds` 缺键 = 空集合 = 只删不插（文件头第三节的那一格）。
   *
   * 主行 `update_time` 跟着刷新：Jimmer 的 `BaseUpdateTimeDraftInterceptor`
   * 在任何一次 `save` 时写它，即使这次只改关联（实测）。
   */
  async assignRoleMenus(context: HttpContext, command: RoleMenuCommand): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const roleId = command.roleId ?? null
    if (roleId === null) {
      // Kotlin `command.roleId ?: throw BusinessException(ROLE_NOT_EXISTS, …)`。
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    await this.requireRole(roleId, tenantId)
    // 落库顺序 = `HashSet` 序（文件头第二节）。`Set` 已经去过重，所以这里不会
    // 出现 `(role_id, menu_id)` 主键冲突 —— 与 `/system/role/create` 的
    // `menus` 不同（那条保留重复、故意撞主键）。
    const menuIds = orderedIds(command.menuIds ?? [])
    const now = currentTimestamp()
    await this.db.transaction(async (session) => {
      await this.db.deletesIn(session, ROLE_MENU_MODEL).where({ roleId })
      if (menuIds.length > 0) {
        await this.db
          .insertsIn(session, ROLE_MENU_MODEL)
          .values(menuIds.map((menuId) => ({ roleId, menuId })))
      }
      await touchRow(this.db, session, ROLE_MODEL, { id: roleId, ...tenantCriteria(tenantId) }, now)
    })
    return true
  }

  /**
   * `POST /system/permission/assign-role-data-scope`。
   *
   * 只写 `data_scope` 与 `data_scope_dept_ids` 两列（Kotlin 这条**没有**
   * `setAssociatedModeAll(REPLACE)`，所以不碰任何关联表）。
   *
   * 三处照抄：
   * 1. **先** `findRoleRequired`，**再**判 `dataScope` 是否为空 —— 实测
   *    `{"roleId":999999}` 回 `角色不存在` 而不是 `数据范围不能为空`，
   *    而 `{"roleId":155}`（角色存在、`dataScope` 缺键）回 `400 数据范围不能为空`；
   * 2. `dataScope` **没有取值域校验**（`0` / `99` 都回 `200 true` 并原样落库），
   *    契约里的 1..5 是前端选项范围；
   * 3. `dataScopeDeptIds` **缺键落 `[]`**，不是「保持原值」（DTO 里是
   *    `NON_NULL` + `EMPTY_SET`）。
   */
  async assignRoleDataScope(
    context: HttpContext,
    command: RoleDataScopeCommand,
  ): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const roleId = command.roleId ?? null
    if (roleId === null) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    // 次序是契约（第 1 条）：角色存在性先于 dataScope 判空。
    await this.requireRole(roleId, tenantId)
    const dataScope = command.dataScope ?? null
    if (dataScope === null) {
      throw platformError('validation', '数据范围不能为空')
    }
    // 落库是**数字字面量**的 JSON 数组（`[...]` 不是 `["…"]`），顺序走 `HashSet`
    // 序 —— 这一列两端共读，`jsonb_typeof(...) = 'number'` 的查询要能命中。
    const deptIds = longSetLiteralOf(orderedIds(command.dataScopeDeptIds ?? []))
    const now = currentTimestamp()
    await this.db.transaction(async (session) => {
      await this.db
        .updatesIn(session, ROLE_MODEL)
        .where({ id: roleId, ...tenantCriteria(tenantId) })
        .set({ dataScope, dataScopeDeptIds: deptIds, updateTime: now })
    })
    return true
  }

  /**
   * `GET /system/permission/list-user-roles?userId=`。
   *
   * 与 `listRoleMenuIds` 同构：先 `findUserRequired`（租户过滤），再从
   * `system_user_role` 投影并按 `HashSet` 序返回。
   *
   * 孤儿行同样保留：实测 `system_user_role` 里有一行 `(2125187798097678336, 99999)`
   * 而 `system_role` 没有 99999，`list-user-roles` 照回 `["99999"]`。
   */
  async listUserRoleIds(context: HttpContext, userId: string): Promise<readonly string[]> {
    const tenantId = visitTenantIdOf(context)
    await this.requireUser(userId, tenantId)
    const mappings = await this.db
      .selects<UserRoleRow>(USER_ROLE_MODEL, USER_ROLE_PROPERTIES)
      .where({ userId })
    return orderedIds(mappings.map((row) => String(row.roleId)))
  }

  /**
   * `POST /system/permission/assign-user-role`。
   *
   * 次序照抄 Kotlin：`userId` 缺键 → 用户不存在 → `validateRolesRequired` →
   * `REPLACE`。三条实测：
   * - `{}` → `1002003003 用户不存在`（**3003**，见 {@link USER_NOT_EXISTS}）；
   * - `{"userId":1,"roleIds":[999999]}` → `1002002000 角色不存在`
   *   （`validateRolesRequired` 的集合相等判据，文件头第七节）；
   * - `{"userId":5,"roleIds":[3,3]}` → 去重成一条，且主行 `update_time` 刷新。
   *
   * `roleIds` **缺键**同样是空集合 → 清空该用户的全部角色（与 `menuIds` 同一条
   * DTO 语义：`NON_NULL` + `EMPTY_SET`）。
   */
  async assignUserRoles(context: HttpContext, command: UserRoleCommand): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const userId = command.userId ?? null
    if (userId === null) {
      throw businessError(USER_NOT_EXISTS, '用户不存在')
    }
    await this.requireUser(userId, tenantId)
    const roleIds = orderedIds(command.roleIds ?? [])
    await this.validateRolesRequired(roleIds, tenantId)
    const now = currentTimestamp()
    await this.db.transaction(async (session) => {
      await this.db.deletesIn(session, USER_ROLE_MODEL).where({ userId })
      if (roleIds.length > 0) {
        await this.db
          .insertsIn(session, USER_ROLE_MODEL)
          .values(roleIds.map((roleId) => ({ userId, roleId })))
      }
      await touchRow(this.db, session, USER_MODEL, { id: userId, ...tenantCriteria(tenantId) }, now)
    })
    return true
  }

  /**
   * `findRoleRequired`：`where(id eq X)` + 可选的 `where(tenantId eq …)`。
   *
   * 只取 `id` 一列（`LIMIT 1`）：判据是「这一行存不存在」，不是「它长什么样」。
   * 存在性判定与随后那次写**不在**同一个事务里 —— 与 Kotlin 一致（它在
   * `transaction { … }` 内调，但 `findRoleRequired` 自己用的是池上的
   * `sqlClient.createQuery`，两者在 Jimmer 里也是两条语句）。照抄，不额外收紧。
   */
  private async requireRole(roleId: string, tenantId: number | null): Promise<void> {
    const rows = await this.db
      .queries<{ readonly id: unknown }>(ROLE_MODEL, ['id'])
      .range({ filters: tenantScoped('id', roleId, tenantId), limit: 1 })
    if (rows.length === 0) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
  }

  /** `findUserRequired`：同 {@link requireRole}，业务码换成 `1002003003`。 */
  private async requireUser(userId: string, tenantId: number | null): Promise<void> {
    const rows = await this.db
      .queries<{ readonly id: unknown }>(USER_MODEL, ['id'])
      .range({ filters: tenantScoped('id', userId, tenantId), limit: 1 })
    if (rows.length === 0) {
      throw businessError(USER_NOT_EXISTS, '用户不存在')
    }
  }

  /**
   * `validateRolesRequired`：空集放过；非空则要求「这些 id 全都可见」。
   *
   * 用 `oneOf` 一条查询取回可见 id 再做集合比较 —— 不写 `count() 相等`：
   * 那个判据在重复元素上会误判（`Set` 去重之后两者等价，但代码要表达
   * 「集合相等」这个语义，而不是它的一个巧合等价形式）。
   *
   * 注意这里**只**用于 `roleIds`。`assign-role-menu` 的 `menuIds` 一个校验
   * 都没有（文件头第七节的不对称）。
   */
  private async validateRolesRequired(
    roleIds: readonly string[],
    tenantId: number | null,
  ): Promise<void> {
    if (roleIds.length === 0) {
      return
    }
    const rows = await this.db
      .queries<{ readonly id: unknown }>(ROLE_MODEL, ['id'])
      .range({
        filters: tenantId === null
          ? [{ kind: 'oneOf', property: 'id', value: [...roleIds] }]
          : [
            { kind: 'oneOf', property: 'id', value: [...roleIds] },
            { kind: 'equals', property: 'tenantId', value: tenantId },
          ],
        // 上限与 `roleIds` 一致：不可能查出比它更多的行，所以 `limit` 取它的长度。
        limit: roleIds.length,
      })
    const visible = new Set(rows.map((row) => String(row.id)))
    const wanted = new Set(roleIds)
    if (visible.size !== wanted.size || [...wanted].some((id) => !visible.has(id))) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
  }
}

/**
 * `assign-role-menu` 的请求体。
 *
 * 判据是 Ktor `call.receive<RoleMenuAssignCommand>()`（**严格 JSON**）：
 * `Content-Type` 必须是 `application/json`、体必须是对象 —— 这两条由路由层
 * 的 `receiveJsonBody` 负责（回 `LEGACY_BODY_SHAPE_ERROR`），这里只管字段。
 *
 * ## `menuIds` 的三态
 *
 * | 提交 | 这里 | 后果 |
 * | --- | --- | --- |
 * | 键不出现 | `undefined` | **清空**（`Set` 的 `EMPTY_SET` 默认值） |
 * | `null` | 抛 400 | `Set` 不是 `Set?`，Jackson 收不了 null |
 * | `[]` | `[]` | 清空（与缺键同结果，但代码路径分开） |
 * | `[…]` | 元素逐个归一 | 见 {@link legacyLongSetOf} |
 *
 * 第一格与第二格的差别是这一层唯一的用途：把「缺键」和「给了 null」分开，
 * 到了服务层两者都会变成空集合 —— 但 `null` **不能**变成空集合，它是 400。
 */
export function parseRoleMenuCommand(
  body: Readonly<Record<string, unknown>>,
): RoleMenuCommand {
  return {
    roleId: legacyBodyLong(body, 'roleId'),
    menuIds: legacyLongSetOf(body, 'menuIds'),
  }
}

/** `assign-role-data-scope` 的请求体（`RoleDataScopeAssignCommand`）。 */
export function parseRoleDataScopeCommand(
  body: Readonly<Record<string, unknown>>,
): RoleDataScopeCommand {
  return {
    roleId: legacyBodyLong(body, 'roleId'),
    dataScope: legacyBodyInt(body, 'dataScope'),
    dataScopeDeptIds: legacyLongSetOf(body, 'dataScopeDeptIds'),
  }
}

/** `assign-user-role` 的请求体（`UserRoleAssignCommand`）。 */
export function parseUserRoleCommand(
  body: Readonly<Record<string, unknown>>,
): UserRoleCommand {
  return {
    userId: legacyBodyLong(body, 'userId'),
    roleIds: legacyLongSetOf(body, 'roleIds'),
  }
}

/**
 * `Set<Long>` 字段（`menuIds` / `roleIds` / `dataScopeDeptIds`）。
 *
 * 三处与 `legacyBodyLongArray`（`@Serialized List<Long>?`）**不同**，因为
 * 这些字段是 `Set<Long>` 而不是 `List<Long>?`：
 *
 * | 提交 | 这里 | `legacyBodyLongArray` |
 * | --- | --- | --- |
 * | 键不出现 | `undefined`（= 空集合） | `undefined`（= 不动这一列） |
 * | `null` | **400** | `null`（= 清空） |
 * | 元素 `null` / `""` / `"null"` / `"  "` | **400** | `null` 元素（原样落库） |
 * | 元素数字 `1.9` | `"1"`（截断） | `"1"` |
 * | 元素字符串 `" 4032 "` | `"4032"`（trim） | `"4032"` |
 * | 元素布尔 / 对象 / 数组 | **400** | **400** |
 *
 * 这三条实测（`assign-role-menu` / `assign-user-role` / `assign-role-data-scope`
 * 各打一遍）：`menuIds: null`、`menuIds: [null]`、`menuIds: [""]`、
 * `roleIds: null`、`dataScopeDeptIds: [null]` 全部回
 * `400 请求体缺失、格式错误或 Content-Type 不受支持`。
 *
 * 为什么 `longSetOf`（`entity-model` 那份读侧工具）不能直接用：它做的是
 * 「把库里的 JSON 解析成字符串数组」，没有「Jackson 收不收」这层判据。
 * 两者看着像，判据完全不同 —— 不要合并。
 */
function legacyLongSetOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
): readonly string[] | undefined {
  if (!(key in body)) {
    return undefined
  }
  const raw = body[key]
  if (!Array.isArray(raw)) {
    // `null` / 字符串 / 对象：`Set` 起不了（不是 `Set?`）。
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const values: string[] = []
  for (const element of raw) {
    // 元素走 `Long`（**非空**）的判据：`null` / `""` / `"null"` / 全空白都是 400，
    // 这是与 `List<Long>?` 的 `legacyBodyLongArray` 最要紧的一处分叉。
    // `legacyBodyLongStrict` 正是那一套（原本只为 `parentId` 平铺列写的，
    // 判据恰好一致：`Long` 而不是 `Long?`）。
    const parsed = legacyBodyLongStrict({ value: element }, 'value')
    if (parsed === undefined || parsed === null) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    values.push(parsed)
  }
  return values
}

/**
 * 主行 `update_time` 刷新：`BaseUpdateTimeDraftInterceptor` 的等价物。
 *
 * 为什么三个 `assign*` 都要调它：Jimmer 在**任何一次** `save` 时写
 * `update_time`，即使那一次只改关联表。实测把 `role 155` 的 `update_time`
 * 置成 `2000-01-01` 后调 `assign-role-menu`，它变成当前时刻，而
 * `code` / `name` / `status` / `creator` / `updater` 一个都没动。
 *
 * 定位条件是 `(id, tenant_id)` 而不是单 `id`：`requireRole` 已经过了租户过滤，
 * 这里再带一次是**同一道门**的第二半 —— 少了它，一个在事务开始后被别的会话
 * 改过租户的行会被跨租户刷 `update_time`。
 */
async function touchRow(
  db: PermissionDbConnection,
  session: OrmSession,
  model: string,
  match: Readonly<Record<string, string>>,
  now: string,
): Promise<void> {
  await db.updatesIn(session, model).where(match).set({ updateTime: now })
}

/** 租户条件：`null` = 不带租户头（超级管理员视角），不过滤。 */
function tenantCriteria(tenantId: number | null): Readonly<Record<string, string>> {
  return tenantId === null ? {} : { tenantId: String(tenantId) }
}

/**
 * `where(id eq X)` + 可选的 `where(tenantId eq …)`。
 *
 * 用 `equals` + **字符串**值：主键会到 19 位（`2125187798097678336`），
 * 经 `number` 中转就指不回同一行；端口对 `bigint` 列按描述符比较，字符串参数
 * 由驱动按列类型解析，两种方言都精确。租户编号在 32 位以内，但这里统一用
 * 字符串 —— 混用两种写法只会让人以为其中一个有精度问题。
 */
function tenantScoped(
  property: string,
  value: string,
  tenantId: number | null,
): readonly FieldFilter[] {
  const filters: FieldFilter[] = [{ kind: 'equals', property, value }]
  return tenantId === null
    ? filters
    : [...filters, { kind: 'equals', property: 'tenantId', value: String(tenantId) }]
}

/** `yyyy-MM-dd HH:mm:ss`（本地时区，与 `role-write.ts` 的 `currentTimestamp` 同口径）。 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

/**
 * `javaHashSetOrder` 的**元素非空**版本。
 *
 * `javaHashSetOrder` 的签名收 `(string | null)[]` 也回 `(string | null)[]`：
 * 它服务的是 `@Serialized Set<Long>`（`data_scope_dept_ids` 允许一个 `null`
 * 元素 —— 那一列的写侧 `role-write.ts` 与读侧 `role-read.ts` 都要用它）。
 *
 * 而本文件这五条端点的集合元素**永远非空**：`Set<Long>` 的 `null` 元素在
 * Jackson 那一层就是 400（见 `legacyLongSetOf`），边表读出来的两列也是
 * NOT NULL。所以这里收窄一次，而不是在每个调用点写 `!` —— 断言失败的位置
 * 会离真正的缺陷很远（一个 `null` 元素能一路走到 INSERT 才炸）。
 */
function orderedIds(values: readonly string[]): readonly string[] {
  const ordered = javaHashSetOrder(values)
  return ordered.map((value) => {
    if (value === null) {
      throw new Error('权限集合里出现了 null 元素（写侧已拦，读侧不该有）')
    }
    return value
  })
}
