/**
 * `/system/role` 写侧：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 对应 Kotlin `RoleServiceImpl`（`generated/service/RoleServiceImpl.kt`），
 * **不是**通用 `PersistentCrudOperations` —— 角色的写侧整条被生成器覆盖了，
 * 所以它没有 `CrudMutationSpi`，而是把校验写在服务方法里：
 *
 * | 方法 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | `create` | `validateAndNormalize` → `INSERT_ONLY` → 回读 | {@link RoleWriteService.create} |
 * | `upsert` | 有 id 先 `validateMutable` → `validateAndNormalize` → `NON_IDEMPOTENT_UPSERT` | {@link RoleWriteService.upsert} |
 * | `update` | id 必填 → `validateMutable` → `validateAndNormalize` → `UPDATE_ONLY`，回受影响行数 | {@link RoleWriteService.update} |
 * | `delete` | 查守卫行 → `validateDeletable` → 删 | {@link RoleWriteService.delete} |
 * | `delete-list` | `distinct` → 全查到否则 400 → `validateDeletable` → 删 | {@link RoleWriteService.deleteList} |
 *
 * 下面每一条都来自 182 真库实测（探针 `wp20`–`wp68`），**不是推理**。
 * 凡是「直觉上应该更合理」的地方都显式写了为什么不改 —— 迁移的判据是
 * 「同一请求两端同结果」，不是「哪边更对」。
 *
 * ## 一、`data` 的三个不同含义
 *
 * | 端点 | `data` | 实测 |
 * | --- | --- | --- |
 * | `create` / `upsert` | **整行**（与 `get` 同形状） | `{"id":"…","menus":[],…}` |
 * | `update` | **受影响行数**（数字） | `1`；带 `menus` 时见 {@link menusWritePlan} |
 * | `delete` / `delete-list` | `true` / `false` | `true` |
 *
 * 中间那条最容易被写成常量 `1`。Jimmer 的 `totalAffectedRowCount` 把
 * **关联变更**和**关联目标的脏检查**都算进去了，而前端 `RoleAssignMenuForm`
 * 把它当「保存成功」的凭据。公式（实测确认，`wp51` / `wp59`）：
 *
 * ```
 * data = 1                          // 角色主行（UPDATE 一定算 1 行）
 *      + |added|                    // 新增的 role_menu_mapping
 *      + |removed|                  // 解除的 role_menu_mapping
 *      + rewritten                  // 被提交了标量键的**元素个数**（不是行数、不是键数）
 * ```
 *
 * `rewritten` 那一条最容易写错成「受影响行数」或「键数」：实测一个元素带
 * 4 个标量键仍是 `+1`（`wp51-A`：`{name,sort,visible,component}` → `data=2`，
 * 即 `1 + 1`）。**是「提交了分量的元素个数」**，同一个元素带几个键都算 1。
 *
 * 第二条陷阱：`rewritten` 不看「值有没有变」。同一份 `name`/`sort` 再提交一次
 * 仍然 `+1`（`wp51-A2` 第二次 `data=3`），因为 Jimmer 做的是一次真实 UPDATE。
 *
 * ## 二、`menus` 是三态（最容易写错的一条）
 *
 * | 请求 | 关联数（204 条基线） | `update` 的 `data` |
 * | --- | --- | --- |
 * | 键**不出现**（或 `null`） | 204 → **204**（不动） | `1` |
 * | `menus: []` | 204 → **0** | `1 + 204 = 205` |
 * | `menus: [{id:1001}]` | 204 → **1** | `1 + 1(新增) + 203(解除) = 205` |
 * | `menus: {}` / `"x"` / `1` / `true` | — | 400 shape 错误 |
 * | `menus: [null]` | — | **500**（Jimmer 拿不到目标实体） |
 * | `menus: [[1001]]` / `["1001"]` / `[1001]` | — | 400 shape 错误 |
 *
 * 把「没给」当「给空」会让一次改名清空角色的全部菜单权限 —— 在 182 上实测过
 * 这个后果（`role 2` 的 204 条一次清光）。
 *
 * ## 三、`menus` 元素里的标量键会**改写 `system_menu`**
 *
 * 这条是 JVM 上真实存在、且 `RoleAssignMenuForm` 会踩到的行为：整棵树
 * （`getSimpleMenusList()` 的结果）被 `el-tree` 勾选后，前端提交的是**完整菜单对象**
 * 而不是 `{id}`。Jimmer 把它当 Draft 合并，于是：
 *
 * - 元素带任一标量键 → 该菜单行被 **UPDATE**（即使值没变，`update_time` 也会刷新），
 *   并**计入 `data`**；
 * - 只带 `{id}` → 不碰 `system_menu`（`data` 就是 `1 + 关联变更`）。
 *
 * 182 实测：`menus: [{id: 1001, name: "RENAMED-BY-ROLE"}]` 之后
 * `GET /system/menu/get?id=1001` 的 `name` 真的变成了 `RENAMED-BY-ROLE`。
 *
 * 可见的列集合由 {@link MENU_WRITABLE} 钉死，与 `SystemMenu` 的属性逐一对应
 * （`wp41` / `wp67` / `wp50` 逐列核对过落库值）：
 *
 * | 键 | 写库 | 计入 `data` |
 * | --- | --- | --- |
 * | `alwaysShow` / `component` / `componentName` / `icon` / `keepAlive` / `name` /
 *   `path` / `permission` / `sort` / `status` / `type` / `visible` | ✓ | ✓ |
 * | `parent`（`{"id":X}`）→ `parent_id` | ✓ | ✓ |
 * | `parentId`（平铺 id）→ `parent_id` | ✓ | ✓ |
 * | `creator` / `updater` → 同名列 | ✓（`{id:0}` → 0、`{id:99999}` → 99999，不校验存在性） | ✓ |
 * | `createTime` / `updateTime` | ✗（被 `DraftInterceptor` 覆盖） | **✓（仍 +1）** |
 * | `children`（`[]` / `null`） | ✗ | **✓（仍 +1）**；非空数组或 `{}` → 500 / 400 |
 * | 未知键（`zzz` / `id2`）、嵌套 `menus` | ✗ | ✗ |
 *
 * 所以「能写库的列」与「能计数的列」是**两个不同的集合**：`createTime` /
 * `updateTime` / `children` 记在 {@link MENU_COUNTED_ONLY}（只计数不写列），
 * 单靠 `MENU_WRITABLE` 会把它们漏成「静默少 1」。
 *
 * ## 四、`menus` 里 `parent` / `parentId` 指向**查不到的目标**时写 NULL
 *
 * 这条是 JVM 的**数据行为**，不是错误（`wp59` / `wp58`）：
 *
 * | 提交 | `system_menu.parent_id` |
 * | --- | --- |
 * | `parent: {"id": 100}`（存在） | `100` |
 * | `parent: {"id": 88888888}`（不存在） | **NULL** |
 * | `parentId: 88888888` / `3000000000` | **NULL** |
 * | `parent: {"id": 0}` / `parentId: 0` / `parentId: -1` | **NULL** |
 * | `parentId: null` | NULL |
 * | `parentId: "null"` / `""` / `"NULL"` | **400**（严格变体，见 `legacyBodyLongStrict`） |
 * | `parent: {"id": null}` / `{"id": ""}` | **500** |
 *
 * 「写 NULL」而不是「写那个 id」的原因：Jimmer 把 `parent` 当 `@ManyToOne` 关联，
 * 先按 id 查目标实体，查不到就把关联判成 `null`（它没有真外键可撞）。
 * 照抄这一条很重要 —— 写进一个悬挂 id 会让 `system_menu` 里出现
 * `parent_id` 指向不存在行的脏数据，而两端 GET 表现相同（读侧会丢掉它），
 * 只有下一次 `ON DELETE` 或树构造才会炸。
 *
 * `0` 视为「未设置」：实测 `parent: {"id": 0}` 与 `parentId: 0` 都落 NULL。
 *
 * ## 五、`status`、`parentId` 之外的「非空列给 null」是**跳过该列**
 *
 * `system_menu` 的 `name` / `sort` / `status` / `type` 都是 NOT NULL。
 * 提交 `menus:[{id, name: null}]` 时 JVM **不报错、也不写 NULL**，而是**不改这一列**
 * （`wp52-B` / `wp63-B`：库里 `name` 保持原值、`update_time` 也没变，`data` 仍 `1`）。
 *
 * 判据是「这一列是否真的能被写」：能写 NULL → 写；NOT NULL → 跳过。
 * 跳过之后该元素可能一个可写列都不剩 —— 那就是「只挂关联」，不计数。
 * 这条**不能**统一成「给 null 就写 NULL」：那会在 NOT NULL 列上撞约束，
 * 把一次本应成功的请求变成 500。
 *
 * `menus[].name` 给字符串 `"null"` 时落库是**字面量 `"null"`**（`wp52-B`），
 * 与 `remark` 一样 —— `String` 列没有 null 字面量识别。
 *
 * ## 六、审计与租户
 *
 * - `createTime` / `updateTime` 由服务端填，请求体里的值**被忽略**
 *   （实测提交 `createTime: "1999-01-01 00:00:00"` 落库是当前时间）；
 *   新建时两者**相同**（同一个时刻），`upsert` 命中已有行只刷新 `updateTime`。
 * - 角色级的 `creator` / `updater` 是**请求体可控**的普通列
 *   （`{"creator":{"id":1}}` 落库 1，`null` 清成 NULL，`{id:0}` 落 0）。
 *   这与「审计时间被忽略」看似矛盾：`createTime` 是 `DraftInterceptor` 写的，
 *   `creator` 是 `@ManyToOne` 列、没有拦截器管它。不照做会让「前端提交 creator」
 *   在两端的落库结果不同。
 * - `tenantId` **总是**被 `visitTenantId` 覆盖（实测提交 `9999` 落库 `2002`）；
 *   `visitTenantId` 为空时落库 `null`。`tenant_id` 只由上下文决定，请求体不参与。
 * - 租户过滤贯穿写侧：`visit-tenant-id: 2001` 时对 `2002` 的行做
 *   `update` / `delete` / `delete-list` 全是 `角色不存在`。
 *
 * ## 七、`status` 的「不给就 500」
 *
 * 实体上是 `val status: Int`（非空、无 `@Default`），契约声明成 required。
 * 但 `validateAndNormalize` 只在**已加载**时校验取值范围
 * （`ImmutableObjects.isLoaded(this, "status")`），没给就跳过 —— 于是：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | `create` 不带 `status` | **500**（`null value in column "status"`） |
 * | `create` `status: null` / `"null"` | **500**（同上，Jackson 把那两种读成「没给」） |
 * | `create` `status: 9` | 400 `状态只能是 0 或 1` |
 * | `update` / `upsert` 不带 `status` | 200，**保留原值**（`UPDATE_ONLY` 不写未加载列） |
 *
 * TS 侧照抄：没有 `status` 时**不提前判 400**，而是让 NOT NULL 约束拒绝
 * （`platform-db` 把 PG 的 `23502` / sql.js 的 `constraint failed` 归一成
 * `conflict`，适配层翻成 500「服务器内部错误」）。两端状态码一致比
 * 「TS 更友好地报 400」重要：这个请求在 JVM 上从未成功过，前端也没有分支依赖它。
 *
 * ## 八、校验次序：Jackson 的请求体解析**先于**业务校验
 *
 * `wp68` 逐条实测（`update id=2`，普通角色）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | 缺 `code` + `menus[].sort:"NULL"` | 400 **shape**（不是 `角色标识不能为空`） |
 * | 缺 `code` + `menus` 正常 | 400 `角色标识不能为空` |
 * | `code:"  "` + `sort:"NULL"` | 400 **shape** |
 * | `status:9` + `sort:"NULL"` | 400 **shape**（先解析、后校验） |
 *
 * 也就是说**整个请求体先被 Jackson 读完**（任一处类型不对就 400），
 * 之后才进 `validateAndNormalize`。TS 侧因此必须先把所有字段解析完再判业务规则，
 * 不能「读到 code 就判空、判空就抛」—— 那会在 `code` 之后、`menus` 之前的坏值上
 * 给出错误的一句话。
 *
 * 唯一的例外是 `update` 的 `id`：`requireMutable`（超管不可改）**先于**
 * `validateAndNormalize`，但**后于**请求体解析（`wp68-A`：`id=1` + 坏 `menus`
 * 是 400 shape，不是 `1002002005`）。所以次序是：
 * 读 id → Jackson 解析全量 → `requireMutable` → `validateAndNormalize`。
 */

import {
  affectedOf,
  bindId,
  longSetLiteralOf,
  repoOf,
} from '@zjarlin/entity-model/backend'
import { platformError, type CallContext, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import {
  businessError,
  legacyBodyBool,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import { In, type EntityManager } from 'typeorm'
import type { MenuCatalogDbConnection, MenuCatalogDbSession } from './contract.ts'
import type { RoleReadService, RoleView } from './role-read.ts'

/** Kotlin `UserConstants` 里的业务码；前端按码分支，不能换成平台通用码。 */
const ROLE_NOT_EXISTS = 1002002000
const ROLE_HAS_MENU = 1002002003
const ROLE_HAS_USER = 1002002004
const ROLE_SUPER_ADMIN_CANNOT_UPDATE = 1002002005
const ROLE_SUPER_ADMIN_CANNOT_DELETE = 1002002006

/** 与 `RoleServiceImpl.SUPER_ADMIN_ROLE` 逐字一致。 */
const SUPER_ADMIN_ROLE = 'super_admin'

/** 契约 `MODEL:systemRole` 的 `status` 取值域（`VALID_STATUSES`）。 */
const VALID_STATUSES: ReadonlySet<number> = new Set([0, 1])

/** `system_role` 上可写的标量列（`tenant_id` 不在此列：只由上下文决定）。 */
const ROLE_SCALARS = [
  'code',
  'name',
  'remark',
  'sort',
  'status',
  'type',
  'data_scope',
  'data_scope_dept_ids',
] as const

/**
 * `menus` 元素里能**改写 `system_menu` 列**的键 → 列名。
 *
 * 与 `SystemMenu` 的标量属性逐一对应，`wp41` / `wp67` 逐列核对过落库值。
 * `parent`（`{"id":X}`）与 `parentId`（平铺 id）都归到 `parent_id`，
 * 但要分别处理它们的类型规则（见 {@link menuScalarsOf}）。
 *
 * `id` 不在表里：它是匹配键，不是待写列。
 */
const MENU_WRITABLE: readonly (readonly [string, string])[] = [
  ['alwaysShow', 'always_show'],
  ['component', 'component'],
  ['componentName', 'component_name'],
  ['icon', 'icon'],
  ['keepAlive', 'keep_alive'],
  ['name', 'name'],
  ['path', 'path'],
  ['permission', 'permission'],
  ['sort', 'sort'],
  ['status', 'status'],
  ['type', 'type'],
  ['visible', 'visible'],
]

/**
 * **只计数、不写列**的 `menus` 元素键。
 *
 * 三个都实测过（`wp41` / `wp60` / `wp63` / `wp65`）：提交它们会让
 * `system_menu.update_time` 刷新、`data` +1，但列值不变。
 *
 * - `createTime` / `updateTime`：`DraftInterceptor` 覆盖掉，写请求里的值不生效；
 * - `children`：`@OneToMany`，`[]` 是「清空子集合」的空操作（不是写 NULL），
 *   非空数组 / `{}` 则是 500 / 400。
 *
 * 为什么必须单独一张表：少写它们会让「前端提交整棵树（含 children 与两个时间）」
 * 在 TS 上算成 `1 + 关联`，而 JVM 上是 `1 + 关联 + 1`。这个差 1 在 204 条的角色上
 * 看不出来，在只挂一个菜单的清空场景里就是 `1` 对 `2`。
 */
const MENU_COUNTED_ONLY: ReadonlySet<string> = new Set(['createTime', 'updateTime', 'children'])

/**
 * `system_menu` 的 NOT NULL 列。
 *
 * 提交这些列的 `null` 时 JVM **跳过该列**而不是报错（`wp52-B` / `wp63-B`），
 * 因为 Jimmer 的 Draft 里 `null` 表示「不加载这一列」，写库里就不进 SET。
 * 可空列（`component` / `icon` / `path` / `permission` / `component_name` /
 * `visible` / `keep_alive` / `always_show` / `parent_id` / `creator` / `updater`）
 * 则**真的写 NULL**。
 *
 * 列名与 `\d system_menu` 的 `Nullable` 列逐字核对过（182）。
 */
const MENU_NOT_NULL_COLUMNS: ReadonlySet<string> = new Set([
  'name',
  'sort',
  'status',
  'type',
  'create_time',
])

/** `dataScopeDeptIds` 是 `@Serialized Set<Long>`（PG 是 `jsonb`，sql.js 是 TEXT）。 */
const DATA_SCOPE_DEPT_IDS = 'data_scope_dept_ids'

/** 契约里的属性名（驼峰）。请求体只认这一个 —— 列名从不出现在 JSON 里。 */
const DATA_SCOPE_PROPERTY = 'dataScopeDeptIds'

/** `menus` 的三态：`undefined` 不动、数组替换、`[]` 清空。 */
type MenuWriteItems = readonly MenuWriteItem[] | undefined

/**
 * 写侧用到的实体元数据名。
 *
 * 实体名是 `@zjarlin/entity-model` 里 `EntitySchema.name`（TypeORM 记这个名字，
 * 不是表名）—— 写表名会得到 `EntityMetadataNotFoundError`。
 */
const ROLE_ENTITY = 'SystemRole'
const MENU_ENTITY = 'SystemMenu'
const MAPPING_ENTITY = 'RoleMenuMapping'
const USER_ROLE_ENTITY = 'SystemUserRole'
const USER_ENTITY = 'SystemUser'

/**
 * `system_menu` 的**列名 → 属性名**。
 *
 * `MenuWriteItem.scalars` 的键是列名（{@link MENU_WRITABLE} 的右列），而
 * `repo.update()` 的部分更新对象要属性名。漏掉一个的后果是「那一列被静默跳过」——
 * `UPDATE` 少了列不会报错，只会让「提交了却没落库」看起来像前端没提交。
 */
const MENU_PROPERTY_OF_COLUMN: Readonly<Record<string, string>> = {
  always_show: 'alwaysShow',
  component: 'component',
  component_name: 'componentName',
  icon: 'icon',
  keep_alive: 'keepAlive',
  name: 'name',
  path: 'path',
  permission: 'permission',
  sort: 'sort',
  status: 'status',
  type: 'type',
  visible: 'visible',
  creator: 'creator',
  updater: 'updater',
}

/** 联表别名；与 `guardRoles` / `countAssignedUsers` 的 `where` 片段一一对应。 */
const ROLE_ALIAS = 'r'
const MAPPING_ALIAS = 'm'
const MENU_ALIAS = 'sm'
const USER_ROLE_ALIAS = 'ur'
const USER_ALIAS = 'u'

/**
 * `system_role` 的**列名 → 属性名**。
 *
 * 为什么需要两张表：`normalized.scalars` 的键是**列名**（`data_scope`），那是
 * {@link ROLE_SCALARS} 带来的、拼 SET 子句时唯一的形状；而 `repo.update(…)` 的
 * 部分更新对象要**属性名**（`dataScope`），否则 TypeORM 会把它当未知列静默丢掉
 * ——而 `UPDATE` 少了列不会报错，只会让「改了字段但没落库」看起来像前端没提交。
 *
 * 不把这个映射并进 `ROLE_SCALARS`：那张表是**列名**的唯一事实源（`REPLACE INTO`
 * 时代的形状），改成复合结构会让「哪一列是 `not null`」这类阅读成本上升，
 * 而这里只有 8 行。
 */
const ROLE_PROPERTY_OF_COLUMN: Readonly<Record<string, string>> = {
  code: 'code',
  name: 'name',
  remark: 'remark',
  sort: 'sort',
  status: 'status',
  type: 'type',
  data_scope: 'dataScope',
  data_scope_dept_ids: 'dataScopeDeptIds',
}

/** 守卫行：只要 `id` / `code` 与「有没有菜单授权」。 */
interface RoleGuardRow {
  readonly id: unknown
  readonly code: unknown
  readonly menu_count: unknown
}

/**
 * `menus` 的一个元素。
 *
 * `id` 是匹配键；`scalars` 只含**真能写库**的列（列名 → 值），
 * `counted` 是这个元素是否**计入 `data`**（等于「提交了任何一个可识别键」）。
 *
 * 为什么要分开：`createTime` / `children` 这类键会被识别（计入 `data`）但
 * 不产生列赋值。合成一个「有标量就计数」的判据会让它们**漏计**，
 * 而合成一个「有键就计数」又会让未知键（`zzz`）**多计**。
 */
interface MenuWriteItem {
  readonly id: string
  /** 列名 → 值；空对象表示「只挂关联」。 */
  readonly scalars: Readonly<Record<string, unknown>>
  /** 提交了任一可识别键（含只计数的那些）→ `true`。 */
  readonly counted: boolean
}

/**
 * `validateAndNormalize` 的结果。
 *
 * 标量列用 `undefined` 表示「没给」、`null` 表示「给了 null」，两者在写库上
 * 完全不同（前者不进 SET、后者写 NULL）：
 * - `upsert` / `update` 上 `undefined` → 不写那一列；
 * - `menus` 上 `undefined` → 关联完全不动；`[]` → 清空；`[x]` → 替换。
 *
 * 键名用**列名**（`data_scope` 而不是 `dataScope`），因为唯一的用途就是拼 SET 子句；
 * 请求体里的驼峰映射在 {@link normalizeRole} 里一次做完，之后不再混用两种命名。
 */
interface NormalizedRole {
  readonly code: string
  readonly name: string
  readonly creator: string | null | undefined
  readonly updater: string | null | undefined
  readonly scalars: Readonly<Record<string, unknown>>
  readonly menus: MenuWriteItems
}

/**
 * 角色写侧。
 *
 * 依赖 `RoleReadService` 回读响应：`create` / `upsert` 要回**整行**（含
 * `menus` / `menuIds` / `status_dictText`），而那是读侧已经实现好的形状。
 * 自己再写一份 `INSERT ... RETURNING` 会把「响应形状」维护在两个地方 ——
 * 读侧一改键序，写侧的响应就分叉。
 */
export class RoleWriteService {
  constructor(
    private readonly db: MenuCatalogDbConnection,
    private readonly read: RoleReadService,
  ) {}

  /**
   * `POST /system/role/create`。
   *
   * 顺序照抄 Kotlin：解析请求体 → `validateAndNormalize` → `INSERT_ONLY` → **回读整行**。
   * 回读而不是用 `RETURNING`：`menus` / `status_dictText` 要跨三张表拼，
   * 复用读侧的 `findOne` 才能保证与 `get` 完全同形状。
   *
   * `id` 是**请求体可控**的（实测 `{"id": 777}` 落库 777；`0` / `-1` 也照样插）。
   * 这与「主键由服务端发号」的直觉相反，但 `INSERT_ONLY` 就是照请求体插 ——
   * 前端 `RoleForm` 的 `formData.id` 在新增时是 `undefined`，所以正常路径
   * 走的仍是发号。`{"id": null}` / `{"id": ""}` 是「没给」→ 发号。
   *
   * 重复的 `menus` id 在这里是 **500**（`wp51-B`）：Jimmer 直接照请求体插两次
   * `role_menu_mapping`，撞 `(role_id, menu_id)` 主键。TS 侧同样不提前去重 ——
   * 见 {@link MenuWriteItem} 与 `menusOf` 的说法。
   */
  async create(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<RoleView> {
    const tenantId = visitTenantIdOf(context)
    // ① 先把整个请求体按 Jackson 的规则读完（任一处类型不对就是 400 shape），
    //    这一步**先于**业务校验 —— 见文件头第八节。
    const parsed = parseRoleBody(body)
    const normalized = normalizeRole(parsed)
    const id = parsed.requestedId ?? legacyIdGenerator.next()
    const now = currentTimestamp()
    await this.db.transaction(async (session) => {
      // `INSERT_ONLY` 的等价物：显式给全每一列（含 `create_time` / `update_time`），
      // 不依赖实体默认值，也不走 `save()`（那是「整行覆盖」语义，缺列会写 NULL）。
      await repoOf(session.manager(), ROLE_ENTITY).insert({
        id,
        createTime: now,
        updateTime: now,
        creator: normalized.creator ?? null,
        updater: normalized.updater ?? null,
        code: normalized.code,
        name: normalized.name,
        remark: normalized.scalars.remark ?? null,
        sort: normalized.scalars.sort ?? null,
        status: normalized.scalars.status,
        tenantId: tenantId === null ? null : String(tenantId),
        type: normalized.scalars.type ?? null,
        dataScope: normalized.scalars.data_scope ?? null,
        // `data_scope_dept_ids` 的取值已经在 `dataScopeDeptIdsOf` 里拼成 JSON 文本
        // （数字字面量、任意精度），这里原样绑定；`null` 是「键缺失」。
        dataScopeDeptIds: normalized.scalars[DATA_SCOPE_DEPT_IDS] ?? null,
      })
      // `menus` 只有**给了**才写（三态语义的第 2、3 支）；`create` 时不存在
      // 「保持不动」的旧关联，所以缺键与 `[]` 的结果相同 —— 但代码路径仍分开，
      // 免得以后复制到 `update` 时丢掉这个区别。
      if (normalized.menus !== undefined) {
        await applyMenusWrite(session.manager(), id, normalized.menus)
      }
    })
    return this.readBack(id, tenantId)
  }

  /**
   * `POST /system/role/upsert`。
   *
   * 有 id 时**先** `validateMutable`（超管不可改），再规范化，再
   * `NON_IDEMPOTENT_UPSERT`。
   *
   * 带一个**不存在的 id** 时 JVM 回 `角色不存在`（实测 `upsert id=99999`）——
   * 这是 `findResponseRequired` 在回读阶段抛的，不是 upsert 失败，**也不是**
   * 插入了一个新行（实测事后 GET 99999 仍是空）。所以这里事后判空并抛同一个码。
   *
   * `NON_IDEMPOTENT_UPSERT` 对已有行的语义是「更新已给出的列」：没给的列保留原值
   * （实测 `upsert id=3` 只给 code/name/status，落库后 `remark` / `sort` / `type`
   * 都还是旧值）。`menus` 走三态，与 `update` 相同。
   *
   * 重复 `menus` id 在**新建**分支是 500（同 `create`），在**已有行**分支是 0
   * （`wp59-C`：Jimmer 的 upsert 会合并成一条关联）。两条分支因此不能共用
   * 一个「先去重」的解析。
   */
  async upsert(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<RoleView> {
    const tenantId = visitTenantIdOf(context)
    const parsed = parseRoleBody(body)
    const id = parsed.requestedId
    if (id !== null) {
      await this.requireMutable(id, tenantId)
    }
    const normalized = normalizeRole(parsed)
    const now = currentTimestamp()
    const savedId = id ?? legacyIdGenerator.next()
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const repo = repoOf(manager, ROLE_ENTITY)
      if (id === null) {
        await repo.insert({
          id: savedId,
          createTime: now,
          updateTime: now,
          creator: normalized.creator ?? null,
          updater: normalized.updater ?? null,
          code: normalized.code,
          name: normalized.name,
          remark: normalized.scalars.remark ?? null,
          sort: normalized.scalars.sort ?? null,
          status: normalized.scalars.status,
          tenantId: tenantId === null ? null : String(tenantId),
          type: normalized.scalars.type ?? null,
          dataScope: normalized.scalars.data_scope ?? null,
          dataScopeDeptIds: normalized.scalars[DATA_SCOPE_DEPT_IDS] ?? null,
        })
        if (normalized.menus !== undefined) {
          await applyMenusWrite(manager, savedId, normalized.menus)
        }
        return
      }
      // 只更新**给出了**的列（`undefined` 的不进 SET），这是「更新已给出列」的
      // 直接翻译；`updateTime` 总是刷新。
      //
      // `repo.update(criteria, partial)` 生成的正是 `UPDATE … SET <只有这些列>`；
      // `undefined` 的键会被 {@link changeSetOf} 语义滤掉（TypeORM 自己也跳过
      // `undefined`，但这里仍显式归一，免得「值恰好是 undefined」时静默少一列）。
      await repo.update(
        { id: bindId(savedId) ?? savedId, ...tenantCriteria(tenantId) },
        roleColumnsOf({ ...normalized, updateTime: now, tenantId }),
      )
      if (normalized.menus !== undefined) {
        // upsert 分支的去重与 `create` 不同：JVM 在已有行上是 0（`wp59-C`）。
        // 这里靠 {@link dedupeMenus} 合并，而 `create` 分支不调用它。
        await applyMenusWrite(manager, savedId, dedupeMenus(normalized.menus))
      }
    })
    const view = await this.read.findOne(savedId, tenantId)
    if (view === null) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    return view
  }

  /**
   * `PUT /system/role/update`。
   *
   * 返回**受影响行数**，不是整行 —— 与 `create` / `upsert` 不同。数字的确切含义
   * 见文件头第一节与 {@link menusWritePlan}。
   *
   * `id` 必填（`null` / `""` / `"null"` → 400 `角色编号不能为空`）；`validateMutable`
   * **先于** `validateAndNormalize`（实测 `update id=1` 给空体回的是
   * `超级管理员角色不允许修改`，不是 `角色标识不能为空`），但**后于**请求体解析。
   */
  async update(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    const tenantId = visitTenantIdOf(context)
    const parsed = parseRoleBody(body)
    const id = parsed.requestedId
    if (id === null) {
      // Kotlin `requireNotNull(loadedId())` → ValidationException `角色编号不能为空`。
      throw platformError('validation', '角色编号不能为空')
    }
    await this.requireMutable(id, tenantId)
    const normalized = normalizeRole(parsed)
    const now = currentTimestamp()
    return this.db.transaction(async (session) => {
      const manager = session.manager()
      const updated = await repoOf(manager, ROLE_ENTITY).update(
        { id: bindId(id) ?? id, ...tenantCriteria(tenantId) },
        roleColumnsOf({ ...normalized, updateTime: now, tenantId }),
      )
      if (normalized.menus === undefined) {
        return affectedOf(updated)
      }
      // update 的重复 id **去重**（标量取最后一次），与 `create` 相反：实测
      // `menus:[{id:1001,name:"D1"},{id:1001,name:"D2"}]` 落库是 `D2`、`data=3`
      // （= 1 + 新增 1 + 改写 1，重复的那个既不多算关联也不多算改写）。
      const plan = await menusWritePlan(manager, id, dedupeMenus(normalized.menus))
      const changed = await applyPlan(manager, id, plan)
      // 主行 + 关联变更 + 被改写的元素。`menus: []` 时 add = 0、rewritten = 0，
      // 所以「清空」与「整体替换」落在同一个公式上，不需要分支。
      return affectedOf(updated) + plan.added.length + plan.removed.length + plan.rewritten
    })
  }

  /**
   * `DELETE /system/role/delete?id=`。
   *
   * 先查守卫行（不存在的 id 回 `角色不存在`，不是 `false`），再
   * `validateDeletable`。删除本身没有级联：`role_menu_mapping` 与
   * `system_user_role` 都要先被守卫拦下，能删就说明它们都是空的。
   */
  async delete(context: CallContext, id: string): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const guard = await this.guardRole(id, tenantId)
    if (guard === null) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    await this.validateDeletable([guard], tenantId)
    const removed = await repoOf(this.db.manager(), ROLE_ENTITY).delete({
      id: bindId(id) ?? id,
      ...tenantCriteria(tenantId),
    })
    return affectedOf(removed) > 0
  }

  /**
   * `DELETE /system/role/delete-list?ids=`。
   *
   * 三条实测定下来的规则（`legacyIdentifiers` 那侧管前两条）：
   *
   * 1. **参数名是 `ids`，不走 `id`**：`?id=3` 是 `请求参数 ids 不能为空`；
   * 2. 逗号**不是**分隔符：`?ids=3,155` 是 `请求参数 ids 格式错误`；
   *    重复的 `?ids=3&ids=3` 是合法的（`getAll` 给两个值，`distinct` 去重）。
   * 3. 有一个查不到就整体 400 `角色不存在`（不是「删掉能删的」）——
   *    `findGuardRoles(ids).size != ids.size` 就抛（`wp47-C`）。
   *
   * 空列表不可达：`?ids=` 在参数解析阶段就是 400，所以这里不重复判空
   * （Kotlin 的 `ids.isEmpty()` 分支在 HTTP 上不可达，只有内部调用会走到）。
   */
  async deleteList(context: CallContext, ids: readonly string[]): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`。
      return true
    }
    const guards = await this.guardRoles(distinct, tenantId)
    if (guards.length !== distinct.length) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    await this.validateDeletable(guards, tenantId)
    const removed = await repoOf(this.db.manager(), ROLE_ENTITY).delete({
      id: In(distinct.map((each) => bindId(each) ?? each)),
      ...tenantCriteria(tenantId),
    })
    return affectedOf(removed) > 0
  }

  /** 回读整行；读不到说明租户过滤把它挡了，显式报错而不是静默回 `null`。 */
  private async readBack(id: string, tenantId: number | null): Promise<RoleView> {
    const view = await this.read.findOne(id, tenantId)
    if (view === null) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    return view
  }

  /**
   * `validateMutable`：超管角色不可改。
   *
   * 判据是**库里那一行的当前 code**，不看请求体（实测把 `code` 改成 `not_super`
   * 也照样 400）。先查守卫行：查不到就是 `角色不存在`，所以在 `update` 上
   * 改一个不存在的 id 得到的是「角色不存在」而不是「超级管理员不允许修改」。
   */
  private async requireMutable(id: string, tenantId: number | null): Promise<void> {
    const guard = await this.guardRole(id, tenantId)
    if (guard === null) {
      throw businessError(ROLE_NOT_EXISTS, '角色不存在')
    }
    if (String(guard.code) === SUPER_ADMIN_ROLE) {
      throw businessError(ROLE_SUPER_ADMIN_CANNOT_UPDATE, '超级管理员角色不允许修改')
    }
  }

  /**
   * `validateDeletable`：三条拒绝，**顺序固定**（`any` 短路）。
   *
   * 1. 含超管 → `超级管理员角色不允许删除`；
   * 2. 任一角色有菜单授权 → `角色已关联菜单权限，无法删除，请先取消角色菜单授权`；
   * 3. 任一角色被用户引用 → `角色已分配给用户，无法删除，请先取消用户的角色授权`。
   *
   * 顺序会改变输出：`delete-list ids=1&ids=2`（超管 + 有菜单的 common）先命中第一条；
   * 调换就变成第二条，前端提示的操作方向完全不同（去改超管 vs 去解绑菜单）。
   */
  private async validateDeletable(
    guards: readonly RoleGuardRow[],
    tenantId: number | null,
  ): Promise<void> {
    if (guards.some((guard) => String(guard.code) === SUPER_ADMIN_ROLE)) {
      throw businessError(ROLE_SUPER_ADMIN_CANNOT_DELETE, '超级管理员角色不允许删除')
    }
    if (guards.some((guard) => Number(guard.menu_count) > 0)) {
      throw businessError(ROLE_HAS_MENU, '角色已关联菜单权限，无法删除，请先取消角色菜单授权')
    }
    const roleIds = guards.map((guard) => String(guard.id))
    if (roleIds.length > 0 && await this.countAssignedUsers(roleIds, tenantId) > 0) {
      throw businessError(ROLE_HAS_USER, '角色已分配给用户，无法删除，请先取消用户的角色授权')
    }
  }

  /**
   * 被用户**在本次租户内**引用的次数（`countAssignedUsers`）。
   *
   * Kotlin 是 `createQuery(SystemUser) { where(table.roles { id valueIn roleIds }) }`
   * 加 `visitTenantId` 过滤 —— 过滤在**用户**表上，不是关联表。
   *
   * ⚠️ 这里用 `system_users.tenant_id` 过滤**用户**（与 Kotlin 一致），所以
   * `system_user_role` 里跨租户的行会被算进来 —— `role_menu_mapping` 与
   * `system_user_role` 都是 FAKE 外键，只有应用层保证一致。照抄 Kotlin 的
   * 语义比「顺手修好它」重要：修了会让同一个 `delete` 在两端给出不同结果，
   * 而那种差异只在脏数据上暴露。
   */
  private async countAssignedUsers(roleIds: readonly string[], tenantId: number | null): Promise<number> {
    // `innerJoin(实体名, …)` 而不是 `innerJoin` 一张表名：TypeORM 需要元数据
    // 才知道「属性名 → 真实列名」，写表名只能写原始列名（那正是本轮要消掉的东西）。
    const qb = repoOf(this.db.manager(), USER_ENTITY)
      .createQueryBuilder(USER_ALIAS)
      .innerJoin(USER_ROLE_ENTITY, USER_ROLE_ALIAS, `${USER_ROLE_ALIAS}.userId = ${USER_ALIAS}.id`)
      .where(`${USER_ROLE_ALIAS}.roleId IN (:...roleIds)`, {
        roleIds: roleIds.map((roleId) => bindId(roleId) ?? roleId),
      })
    return tenantId === null
      ? qb.getCount()
      : qb.andWhere(`${USER_ALIAS}.tenantId = :userTenantId`, { userTenantId: String(tenantId) }).getCount()
  }

  private async guardRole(id: string, tenantId: number | null): Promise<RoleGuardRow | null> {
    const [guard] = await this.guardRoles([id], tenantId)
    return guard ?? null
  }

  /**
   * 批量取守卫行。
   *
   * `menu_count` 用一条子查询取回，而不是先查角色再查关联：`delete-list` 要判
   * 「任一角色有菜单」，逐角色查会变成 N+1；而 `LEFT JOIN + GROUP BY` 在
   * 没有关联时给 `0`（`COUNT(m.menu_id)` 不数 NULL），正好是这里要的语义。
   */
  private async guardRoles(
    ids: readonly string[],
    tenantId: number | null,
  ): Promise<readonly RoleGuardRow[]> {
    if (ids.length === 0) {
      return []
    }
    const qb = repoOf(this.db.manager(), ROLE_ENTITY)
      .createQueryBuilder(ROLE_ALIAS)
      .select([])
      // 别名必须显式给：`CAST(r.id AS TEXT)` 的别名里带引号与括号，读回时取不到键。
      .addSelect('CAST(r.id AS TEXT)', 'id')
      .addSelect('r.code', 'code')
      .addSelect('COUNT(m.menuId)', 'menu_count')
      .leftJoin(MAPPING_ENTITY, MAPPING_ALIAS, `${MAPPING_ALIAS}.roleId = ${ROLE_ALIAS}.id`)
      .where(`${ROLE_ALIAS}.id IN (:...roleIds)`, {
        roleIds: ids.map((id) => bindId(id) ?? id),
      })
      // `GROUP BY r.id, r.code`：PostgreSQL 要求「选出来的非聚合列都出现在 GROUP BY 里」。
      .groupBy(`${ROLE_ALIAS}.id`)
      .addGroupBy(`${ROLE_ALIAS}.code`)
    const rows = tenantId === null
      ? await qb.getRawMany<RoleGuardRow>()
      : await qb
          .andWhere(`${ROLE_ALIAS}.tenantId = :roleTenantId`, { roleTenantId: String(tenantId) })
          .getRawMany<RoleGuardRow>()
    return rows
  }
}

/**
 * `system_role` 的**部分更新对象**（属性名 → 值，`undefined` 表示「没给」）。
 *
 * 与「拼 SET 子句」的写法等价，唯一的差别是这里产出的是
 * `repo.update()` 的部分更新对象：TypeORM 只为出现的键写列，正是
 * `SaveMode.UPDATE_ONLY` 的语义。`updateTime` **每次都写**（`BaseUpdateTimeDraftInterceptor`
 * 在任何一次保存上刷新它），`tenantId` 只在上下文给了租户时写。
 *
 * 为什么不复用 `normalized.scalars` 直接拼键：那张表的键是**列名**
 * （`data_scope`），`repo.update()` 要属性名（`dataScope`）。未知键会被静默丢掉，
 * 于是「提交了但没落库」看起来像前端没提交 —— 这个映射必须在编译期就能看见。
 */
function roleColumnsOf(input: {
  readonly code: string
  readonly name: string
  readonly creator: string | null | undefined
  readonly updater: string | null | undefined
  readonly scalars: Readonly<Record<string, unknown>>
  readonly updateTime: string
  readonly tenantId: number | null
}): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const [column, property] of Object.entries(ROLE_PROPERTY_OF_COLUMN)) {
    const value = input.scalars[column]
    // `undefined` 是「没给」—— 不写这一列；`null` 是「给了 null」—— 写 SQL NULL。
    if (value !== undefined) {
      patch[property] = value
    }
  }
  for (const [property, value] of [
    ['code', input.code],
    ['name', input.name],
    ['creator', input.creator],
    ['updater', input.updater],
    ['updateTime', input.updateTime],
    ['tenantId', input.tenantId === null ? undefined : String(input.tenantId)],
  ] as const) {
    if (value !== undefined) {
      patch[property] = value
    }
  }
  return patch
}

/**
 * 租户条件片段（`repo.update` / `repo.delete` 的 criteria）。
 *
 * `null` = 不过滤（`visitTenantId` 缺席时看全部），所以回空对象而不是
 * `{ tenantId: undefined }` —— 后者在 TypeORM 的 criteria 里会被当成
 * 「这一列没有条件」，虽然结果相同，但读代码时要多绕一步才能确认。
 */
function tenantCriteria(tenantId: number | null): Record<string, string> {
  return tenantId === null ? {} : { tenantId: String(tenantId) }
}

/**
 * 请求体的**全量解析结果**（Jackson 那一层的产物）。
 *
 * 单独成型而不直接给 {@link normalizeRole} 理由是校验次序（文件头第八节）：
 * Jackson 先读完整个请求体，业务校验在后。把两件事写在一个函数里会让
 * 「读到 `code` 就判空并抛出」成为自然写法，于是 `code` 之后的坏值上给出
 * 错误的那句话。
 *
 * 所有 `null` 都保留（它们是「显式清空」），`undefined` 是「没给」。
 */
interface ParsedRoleBody {
  /** 请求体里的 `id`（`null` = 没给或给了解析不出主键的值）。 */
  readonly requestedId: string | null
  readonly code: string | null | undefined
  readonly name: string | null | undefined
  readonly remark: string | null | undefined
  readonly sort: number | null | undefined
  readonly status: number | null | undefined
  readonly type: number | null | undefined
  readonly dataScope: number | null | undefined
  readonly dataScopeDeptIds: string | null | undefined
  readonly creator: string | null | undefined
  readonly updater: string | null | undefined
  readonly menus: MenuWriteItems
}

/**
 * 按 Jackson 的规则把整个请求体读完。
 *
 * 顺序即**字段类型错误的报出顺序**：JVM 上 Jackson 按属性声明序解析
 * （`BaseEntity.id/createTime/updateTime` → `BaseAudit.updater/creator` →
 * `BaseDateTime` → `SystemRole` 自己的属性），所以先 `id`，再审计与标量，
 * 最后 `menus`。实测（`wp68`）只验证了「menus 的坏值会盖过 code 的业务校验」，
 * 字段之间的先后在两端都用同一种「第一个坏值就抛」的语义，具体名字不必对齐。
 *
 * `dataScopeDeptIds` 的 `"null"` / `""` 是 **400**（`wp56-A`）：它是 `Set<Long>`，
 * Jackson 收到标量（不是数组）就是类型错误，连 null 字面量都不认。
 * 与单个 `Long?` 属性不同 —— 那条是「`"null"` 读成 null」。
 */
function parseRoleBody(body: Readonly<Record<string, unknown>>): ParsedRoleBody {
  const requestedId = legacyBodyLong(body, 'id') ?? null
  const creator = legacyBodyRef(body, 'creator')
  const updater = legacyBodyRef(body, 'updater')
  const code = legacyBodyText(body, 'code')
  const name = legacyBodyText(body, 'name')
  const remark = legacyBodyText(body, 'remark')
  const sort = legacyBodyInt(body, 'sort')
  const status = legacyBodyInt(body, 'status')
  const type = legacyBodyInt(body, 'type')
  const dataScope = legacyBodyInt(body, 'dataScope')
  const dataScopeDeptIds = dataScopeDeptIdsOf(body)
  const menus = menusOf(body)
  return {
    requestedId,
    code,
    name,
    remark,
    sort,
    status,
    type,
    dataScope,
    dataScopeDeptIds,
    creator,
    updater,
    menus,
  }
}

/**
 * 业务校验（`RoleServiceImpl.validateAndNormalize`）：`code` → `name` → `status` 取值范围。
 *
 * `code` / `name` 的「必填」判据是 **trim 后非空**（`loadedString(...)?.trim()?.takeIf(String::isNotEmpty)`），
 * 所以 `"   "` 是「不能为空」而不是「格式错误」（`wp57-A`）。两者的区别在
 * Jackson 层已经做完：能给到这个函数的 `""` / `"  "` 一定是字符串，
 * 而 `[]` / `{}` 早在 {@link parseRoleBody} 就被判成 400 shape。
 *
 * `code` / `name` 一旦通过就**落库 trim 后的值**（实测 `"  p6  "` → `p6`），
 * 而其余文本列（`remark`）原样保留 —— Kotlin 只对这两个调了 `.trim()`。
 *
 * `null` 与 `undefined` 在这里**同效**：`loadedString` 只在**加载了**属性时返回值，
 * `null` 也算「加载了但没有」 → `trim()` 后为空 → 报必填错误。实测
 * `update {"code": null}` 回 `角色标识不能为空`（`wp57-A`）。
 */
function normalizeRole(parsed: ParsedRoleBody): NormalizedRole {
  const code = trimmedOrNull(parsed.code)
  if (code === null) {
    throw platformError('validation', '角色标识不能为空')
  }
  const name = trimmedOrNull(parsed.name)
  if (name === null) {
    throw platformError('validation', '名称不能为空')
  }
  const status = parsed.status
  if (status !== null && status !== undefined && !VALID_STATUSES.has(status)) {
    throw platformError('validation', '状态只能是 0 或 1')
  }
  return {
    code,
    name,
    creator: parsed.creator,
    updater: parsed.updater,
    scalars: {
      code,
      name,
      remark: parsed.remark,
      sort: parsed.sort,
      status,
      type: parsed.type,
      data_scope: parsed.dataScope,
      // `tenant_id` 刻意不在这里：它只由 `visitTenantIdOf(context)` 决定。
      [DATA_SCOPE_DEPT_IDS]: parsed.dataScopeDeptIds,
    },
    menus: parsed.menus,
  }
}

/**
 * `menus` 的三态解析：缺键 / `null` → `undefined`；数组 → 元素；非数组 → 400。
 *
 * 五个实测边界（`wp55`）：
 * - `{"menus": null}` 与缺键同效（Jackson 把 `null` 读成「没给」）；
 * - **空对象元素 `{}`** 是 500（Jimmer 拿不到目标实体），不是 400；
 * - **`null` 元素**是 500；**数组元素**（`[[1001]]` / `[1001]` / `["1001"]`）是 400；
 * - 元素里的 `id` 为 `null` / `""` / `"null"` → 500（不是 400、也不是发号）；
 * - 元素里的 `id: 0` / `-1` 是合法主键（会插进去，读侧查不出）。
 *
 * 所以这里只把「不是数组 / 元素不是对象」判成 400（Jackson 层的失败），
 * 其余交给显式报错（普通 `Error` → 500）。
 *
 * **不去重**：`create` / `upsert`(新建) 上重复 id 是主键冲突 → 500，
 * `update` / `upsert`(已有行) 上是合并。两种语义由调用方决定（见
 * `dedupeMenus`），不在这里做 —— 在这里做会让 `create` 那个 500 静默消失。
 */
function menusOf(body: Readonly<Record<string, unknown>>): MenuWriteItems {
  if (!('menus' in body)) {
    return undefined
  }
  const raw = body.menus
  if (raw === null) {
    return undefined
  }
  if (!Array.isArray(raw)) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  const items: MenuWriteItem[] = []
  for (const element of raw) {
    if (element === null) {
      throw new Error('menus 含 null 元素，无法构造菜单实体')
    }
    if (typeof element !== 'object' || Array.isArray(element)) {
      throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
    }
    const record = element as Readonly<Record<string, unknown>>
    const id = legacyBodyLong(record, 'id') ?? null
    if (id === null) {
      throw new Error('menus 元素缺少 id，无法构造菜单实体')
    }
    items.push({ id, ...menuScalarsOf(record) })
  }
  return items
}

/**
 * 合并重复的 `menus` id，保留**最后一次**的标量。
 *
 * 只在 `update` 与 `upsert`(已有行) 上调用。JVM 在两条路径上的行为是
 * 「同一菜单合并成一条关联、标量后者覆盖前者」（`wp51-B` 实测：
 * `[{id:1001,name:"D1"},{id:1001,name:"D2"}]` 落库 `D2`、`data=3`）。
 *
 * `counted` 取**或**：任一出现带可识别键就算计数，因为 Jimmer 对同一个目标
 * 只掉脏一次 —— 两次都带键也只有一次 UPDATE。实测重复元素 `data=3` 是
 * `1 + 新增 1 + 改写 1`，不是 `1 + 1 + 2`。
 */
function dedupeMenus(items: readonly MenuWriteItem[]): readonly MenuWriteItem[] {
  const order: string[] = []
  const merged = new Map<string, MenuWriteItem>()
  for (const item of items) {
    const existing = merged.get(item.id)
    if (existing === undefined) {
      order.push(item.id)
      merged.set(item.id, item)
      continue
    }
    merged.set(item.id, {
      id: item.id,
      scalars: { ...existing.scalars, ...item.scalars },
      counted: existing.counted || item.counted,
    })
  }
  return order.map((id) => merged.get(id)!)
}

/**
 * 一个 `menus` 元素里的所有可识别键 → `{ scalars, counted }`。
 *
 * 三条规则都来自实测，且**互不相同**：
 *
 * 1. {@link MENU_WRITABLE} 的标量：能写就写；NOT NULL 列上的 `null` 跳过
 *    （见 {@link MENU_NOT_NULL_COLUMNS}），跳过之后**不计数**（`wp52-B`：
 *    `name: null` 让 `data` 停在 `1`）；
 * 2. `parent` / `parentId`：解析成 `parent_id`，目标查不到就写 NULL
 *    （见 {@link resolveMenuParent}）；
 * 3. `creator` / `updater`：普通可空列，`{"id":X}` 直接落 X，`null` 清空；
 * 4. {@link MENU_COUNTED_ONLY}：**只计数**，不产生列赋值；
 * 5. 未知键与嵌套 `menus`：完全忽略（既不写也不计数）。
 *
 * 第 1 条里「NOT NULL 列给 null 跳过」和第 4 条「不写但计数」是两件事，
 * 所以 `counted` 必须单独回传，不能由 `Object.keys(scalars).length > 0` 推导。
 */
function menuScalarsOf(record: Readonly<Record<string, unknown>>): {
  readonly scalars: Readonly<Record<string, unknown>>
  readonly counted: boolean
} {
  const scalars: Record<string, unknown> = {}
  let counted = false
  for (const [property, column] of MENU_WRITABLE) {
    const value = menuColumnValue(record, property)
    if (value === undefined) {
      continue
    }
    // NOT NULL 列上的 `null` 是「**不加载**这一列」—— 这与「加载了、值是 null」
    // 是两件事。前者连 `update_time` 都不刷新、也**不计入 `data`**
    // （实测 `wp52-B` / `wp60`：`menus:[{id,name:null}]` → `data=1`、
    // `system_menu.update_time` 不变），后者才是一次真实 UPDATE。
    //
    // 所以 `counted` 只能在这一列**真的会被写**时置位。写成「见到键就计数」
    // 会让 `{name:null,sort:null}` 从 `1` 变成 `2`。
    if (value === null && MENU_NOT_NULL_COLUMNS.has(column)) {
      continue
    }
    counted = true
    scalars[column] = value
  }
  // `parent`（关联对象）与 `parentId`（平铺 id）都映射到 `parent_id`。
  // 两者共存时**后出现的赢**（实测 `wp61-C`：写在后面的那个生效），
  // 而 JS 对象的键序就是提交序（`JSON.parse` 保序），所以按此扫描。
  // `parent_id` 是**可空**列，所以 `null` 也是一次真实写入（`parent:null` 实测
  // 会清掉父级并计入 `data`，`wp60`）。
  const parent = menuParentOf(record)
  if (parent !== undefined) {
    counted = true
    scalars.parent_id = parent
  }
  for (const property of ['creator', 'updater'] as const) {
    const value = legacyBodyRef(record, property)
    if (value === undefined) {
      continue
    }
    counted = true
    scalars[property] = value
  }
  for (const property of MENU_COUNTED_ONLY) {
    if (!(property in record)) {
      continue
    }
    // `children` 是唯一有「类型」要求的：`[]` 是空操作（但计数），`null` 与
    // 「没给」同效（**不计数**），非空数组与 `{}` 分别在 JVM 上是 500 / 400。
    // 其余（两个时间）任何 JSON 值都被忽略。
    //
    // `children: null` 不计数这一条是 PG 实测出来的（`wp69` 的 C13）：
    // 它在 sql.js 那轮被写成「计数」，因为 `assertChildrenShape` 把 `null`
    // 当合法值放过、而后面的 `counted = true` 又无条件执行。JVM 上
    // `@OneToMany` 的 `null` 就是「不加载这个集合」——连 `update_time` 都不刷新。
    if (property === 'children') {
      assertChildrenShape(record.children)
      if (record.children === null) {
        continue
      }
    }
    counted = true
  }
  return { scalars, counted }
}

/**
 * `menus` 元素里一个标量键的**列值**（`undefined` = 没给 / 跳过）。
 *
 * 按列的实际类型走对应的 `legacyBody*`，三条规则都实测过（`wp50` / `wp62`）：
 *
 * | 列类型 | 收什么 |
 * | --- | --- |
 * | `Boolean?`（`alwaysShow` / `keepAlive` / `visible`） | `true`/`false`、`"true"`/`"false"`（大小写不敏感）、任意整数 |
 * | `Int`（`sort` / `status` / `type`） | 数字（浮点截断）、数字字符串；`""`/`"null"` → null（再由 NOT NULL 判据跳过） |
 * | `String?`（其余） | 字符串、数字、布尔；`"null"`/`""` 是**字面量** |
 *
 * 布尔**不收** `"1"`（`wp62-A`：400），整型**不收** `true`（400）—— 两条都是
 * Jackson 各反序列化器的实际边界，不是「宽松/严格」的选择。
 */
function menuColumnValue(
  record: Readonly<Record<string, unknown>>,
  property: string,
): unknown {
  if (BOOLEAN_MENU_PROPERTIES.has(property)) {
    return legacyBodyBool(record, property)
  }
  if (INTEGER_MENU_PROPERTIES.has(property)) {
    return legacyBodyInt(record, property)
  }
  return legacyBodyText(record, property)
}

/** `SystemMenu` 的布尔标量；其余非整型属性一律按文本处理。 */
const BOOLEAN_MENU_PROPERTIES: ReadonlySet<string> = new Set([
  'alwaysShow',
  'keepAlive',
  'visible',
])

/** `SystemMenu` 的整型标量（`sort` / `status` / `type`）。 */
const INTEGER_MENU_PROPERTIES: ReadonlySet<string> = new Set(['sort', 'status', 'type'])

/**
 * 元素里的 `parent`（关联对象）/ `parentId`（平铺 id）→ `parent_id` 的**原始值**。
 *
 * 返回 `undefined` = 两个键都没给；`null` = 显式清空；字符串 = 待存在性判定的 id。
 *
 * 两者共存时**后出现的赢**（`wp61-C`：`{"parent":{"id":1},"parentId":100}` → 100，
 * 反过来 → 1）。JS 对象保留 `JSON.parse` 的键插入序，所以按 `Object.keys` 扫描
 * 就能得到与 JVM「后写的属性覆盖先写的」相同的结论。
 *
 * 类型规则两边不同，必须分开走：
 * - `parent` 走 {@link legacyBodyRef}：只收对象，`{"id":null}` / `{"id":""}` → 500；
 * - `parentId` 走 {@link legacyBodyLongStrict}：`"null"` / `""` / `"NULL"` → 400。
 *
 * 这两条**不能**统一成「都走宽松 Long」：那会让 `parentId:"null"` 静默清空
 * 父级，而 JVM 上它是一个 400。也不会让人误以为「反正都写 NULL」——
 * 只有**解析出来了但目标不存在**才是 NULL。
 */
function menuParentOf(record: Readonly<Record<string, unknown>>): string | null | undefined {
  let resolved: string | null | undefined
  for (const key of Object.keys(record)) {
    if (key === 'parent') {
      resolved = legacyBodyRef(record, 'parent')
    } else if (key === 'parentId') {
      resolved = legacyBodyLongStrict(record, 'parentId')
    }
  }
  return resolved
}

/**
 * `children` 的形状断言。
 *
 * 三个实测分支（`wp55` / `wp63` / `wp64`）：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `children: []` | 空操作（**但计入 `data`**，`update_time` 也刷新） |
 * | `children: null` | 同「没给」：不计数、不刷新 |
 * | `children: [{id:…}]`（非空） | **500**（Jimmer 找不到要挂的子实体） |
 * | `children: {}`（非数组非 null） | **400**（Jackson 层） |
 *
 * 「非空 → 500」这条不是缺陷复刻：JVM 上它确实崩，且没有任何客户端依赖它成功。
 * 归成 400 会让「客户端提交了坏形状」与「服务端缺能力」混成一类，
 * 而这正是前端监控要分开看的两种。
 */
function assertChildrenShape(value: unknown): void {
  if (value === null) {
    return
  }
  if (!Array.isArray(value)) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  if (value.length > 0) {
    throw new Error('menus 元素的 children 非空，无法构造菜单实体')
  }
}

/**
 * `@Serialized Set<Long>`（`data_scope_dept_ids`，PG 是 `jsonb`）的规范化。
 *
 * ## 为什么元素写成字符串数组
 *
 * 读侧 `deptIdsOf` 输出的是十进制**字符串**数组（`["112","100",…]`），
 * 三处（Kotlin `Set<Long>` → JSON、PG `jsonb`、sql.js TEXT）都要能读回来，
 * 字符串是唯一都无损的形态。PG 驱动不会替 `jsonb` 做 `JSON.stringify`，
 * 而 sql.js 是 TEXT 列、也必须给字符串。
 *
 * ## 元素可以是 `null`
 *
 * `Set<Long>` 在 Kotlin 里是非空类型，但 Jackson 把 `[null]` / `["null"]` /
 * `[""]` / `["  "]` 都读成了**一个 null 元素**，落库就是 `[null]`
 * （`wp50-B`）。这不是「宽松」—— 是 `Long` 反序列化器的 null 字面量识别在
 * 集合元素这一层同样生效。所以这里不能只收数组后逐个当 Long 解析：
 * 那会把 `""` 判成 400，而 JVM 上是「存一个 null」。
 *
 * `{}` / `true` / `"abc"` / `"5.0"` 才是真的 400（`wp50-B` 全部实测）。
 *
 * ## 顺序是 Java `HashSet<Long>` 的桶序
 *
 * 这条是陷阱：很容易以为「排序一下更整齐」或者「保持插入序」。
 * 182 实测（每次都新建角色再 update，排除脏状态）：
 *
 * | 提交 | 落库 |
 * | --- | --- |
 * | `[100, 112]` | `["112","100"]` |
 * | `[33, 17, 1]` | `["33","17","1"]` |
 * | `[200, 100, 8, 17, 300, 5, 999]` | `["17","100","5","999","200","8","300"]` |
 * | `[7, 8, 23, 24]` | `["7","23","8","24"]` |
 * | `[null, 100, 112]` | `[null,"112","100"]` |
 * | `[16, 0, null]` | `["16","0",null]` |
 * | `[1, 2, 3, 17, null]` | `[null,"1","17","2","3"]` |
 *
 * 既不是升序也不是插入序，而是 `HashSet` 的遍历序 —— 真实数据里
 * `role 155` 的 8 个编号就是 `["112","100","102","103","104","105","107","108"]`，
 * 对拍按字节比时这就是**契约**。照抄算法见 {@link javaHashSetOrder}。
 *
 * 空数组落库成 `[]`（不是 NULL）：实测 `dataScopeDeptIds: []` 之后
 * `GET` 回 `"dataScopeDeptIds": []`，而 `null` 是键缺失。
 * 标量（`"null"` / `""` / `{}` / `"x"`）一律 400：它是 `Set` 不是 `Set?` 的单值形态。
 *
 * 落库的 JSON 里元素是**数字**（见 {@link deptIdsJson}）；读回时再归一成
 * 十进制字符串（见 `role-read.ts` 的 `deptIdsOf`）—— 前端拿它跟 `el-tree` 的
 * `node-key` 字符串直接比，回 number 会静默勾不上。
 */
function dataScopeDeptIdsOf(
  body: Readonly<Record<string, unknown>>,
): string | null | undefined {
  if (!(DATA_SCOPE_PROPERTY in body)) {
    return undefined
  }
  const raw = body[DATA_SCOPE_PROPERTY]
  if (raw === null) {
    return null
  }
  if (!Array.isArray(raw)) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  const values: (string | null)[] = []
  for (const element of raw) {
    values.push(deptIdOf(element))
  }
  return deptIdsJson(javaHashSetOrder(values))
}

/**
 * `Set<Long>` → `jsonb` 文本，元素写成**数字字面量**而不是字符串。
 *
 * JVM 的 `@Serialized Set<Long>` 交给 Jackson 序列化成 `[null, 1, 17, 2, 3]`
 * ——数字，不是 `["1","17"]`。这一条是 182 上逐字节比 `data_scope_dept_ids::text`
 * 才看出来的（`wp69` 的落库对拍）：响应体两侧完全一致，只有库里的类型不同。
 *
 * 为什么值得照抄：`system_role` 这一列是**两侧共读**的——迁移期 JVM 仍可能读
 * 同一行；把 `Long` 集合存成字符串数组，Jimmer 那边要靠 Jackson 的标量强转
 * 才读得回来，而任何按 `jsonb_typeof(...) = 'number'` 写的查询都会漏行。
 *
 * 为什么手写而不用 `JSON.stringify`：`JSON.stringify([1e18])` 是
 * `[1000000000000000000]`（对，但这只是巧合），而 `[9223372036854775807]`
 * 会变成 `[9223372036854776000]` —— JS 的 double 只有 53 位尾数。集合里的
 * 值是**十进制字符串**（`legacyBodyLong` 已经规范化过），直接拼进去就是
 * 任意精度的数字字面量，PG 的 `jsonb` 走 `numeric`，不会丢位。
 */
function deptIdsJson(values: readonly (string | null)[]): string {
  return `[${values.map((value) => value ?? 'null').join(',')}]`
}

/**
 * `dataScopeDeptIds` 的一个元素。
 *
 * 复用 `Long?` 的宽松语义（`""` / `"  "` / `"null"` → `null`），但**元素位置**
 * 的 `null` 是「集合里存一个 null」而不是 400 —— 所以这里把 `legacyBodyLong`
 * 的 `undefined`（缺键）与 `null` 分开，但两者都映射成集合里的 `null`。
 *
 * `5.5` → `"5"`（截断）、`1e18` → `"1000000000000000000"`、
 * `9223372036854775808` → 400（越 64 位）、`"007"` → `"7"`。
 * 全部 182 实测（`wp50-B` / `wp61-A` / `wp62-D`）。
 */
function deptIdOf(element: unknown): string | null {
  if (element === null) {
    return null
  }
  // `legacyBodyLong` 收「只含一个键的对象」，这里把元素包成 `{value}` 再取，
  // 复用它那一整套（截断 / trim / 范围 / null 字面量）规则，不重写一遍。
  const value = legacyBodyLong({ value: element }, 'value')
  return value ?? null
}

/**
 * 复刻 Java `HashSet<Long>` 的**遍历顺序**（Jimmer 用 `HashSet` 存 `Set<Long>`，
 * 序列化时按它的迭代序写出）。
 *
 * `HashSet` 是「数组 + 链表」的开链哈希：容量 16 起、装载因子 0.75，
 * 元素落在 `hash & (capacity - 1)` 这个桶里，遍历时**按桶号升序、桶内按插入序**。
 * `Long.hashCode()` 是 `(int)(value ^ (value >>> 32))`。
 *
 * 为什么值得照抄：`role 155` 的 8 个编号在真库里就是 `["112","100",…]` 这个
 * 非升序，前端把它直接渲染成多选框的选中值，对拍按字节比。写成升序会让
 * 「保存一次数据权限」在两端产生不同的库内容 —— 而这在页面上看不出来。
 *
 * 元素数超过 `capacity * 0.75` 时扩容（翻倍并重排所有元素），最多到 `1 << 30`。
 *
 * ## `null` 元素的哈希是 0
 *
 * `HashSet` 允许一个 `null`，它的桶号按 `0` 算（`HashMap.hash(null) = 0`）。
 * 实测（`wp50-B`）：`[null,100,112]` → `[null,'112','100']`（`null` 在 0 号桶、
 * 最先）、`[16,0,null]` → `['16','0',null]`（`0` 的哈希是 0，也在 0 号桶，
 * 但比 `null` 后插入，所以排它后面）。这两条一起证明「null 与 0 同桶、桶内按插入序」。
 */
export function javaHashSetOrder(
  values: readonly (string | null)[],
): readonly (string | null)[] {
  /** 去重但保留首次出现的位置（`HashSet.add` 对重复元素不改变结构）。 */
  const unique: (bigint | null)[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const parsed = value === null ? null : BigInt(value)
    const key = parsed === null ? '\u0000null' : parsed.toString()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(parsed)
    }
  }
  let capacity = 16
  // `HashMap` 的扩容条件：`size > capacity * 0.75`（且已有冲突才真的翻倍）。
  // 这里不模拟「无冲突不扩容」那条优化：它只在 `size == 12` 且无冲突时省一次
  // 翻倍，而那次翻倍**不改变**遍历序（桶号会重排但相对顺序不变），所以省掉安全。
  while (unique.length > capacity * 0.75 && capacity < 1 << 30) {
    capacity <<= 1
  }
  const buckets = new Map<number, (bigint | null)[]>()
  for (const value of unique) {
    // `null` 的桶号是 0（`HashMap.hash(null) === 0`）。
    const index = value === null ? 0 : (longHashCode(value) & (capacity - 1)) >>> 0
    const bucket = buckets.get(index)
    if (bucket === undefined) {
      buckets.set(index, [value])
    } else {
      bucket.push(value)
    }
  }
  const ordered: (string | null)[] = []
  for (const index of [...buckets.keys()].sort((left, right) => left - right)) {
    for (const value of buckets.get(index)!) {
      ordered.push(value === null ? null : value.toString())
    }
  }
  return ordered
}

/**
 * Java `Long.hashCode()`：`(int)(value ^ (value >>> 32))`。
 *
 * `>>> 32` 是**逻辑**右移（高 32 位补零），负数的低 32 位因此保持不变 ——
 * 所以 `-1` 的哈希是 `0xFFFFFFFF`（有符号 `-1`），桶号是 `capacity - 1`。
 * 实测 `[-1, 1]` 的落库序是 `["-1","1"]`（`-1` 在最后一个桶，但只有两个元素时
 * 它就是最后），与这条算法一致。
 */
function longHashCode(value: bigint): number {
  const low = Number(BigInt.asUintN(32, value))
  const high = Number(BigInt.asUintN(32, value >> 32n))
  // `| 0` 把结果收成有符号 32 位，与 Java 的 `(int)` 强转一致。
  return (low ^ high) | 0
}

/** `menus` 关联的写入计划：算好再加删除、插入，避免读到「插了一半」的中间态。 */
interface MenusWritePlan {
  /** 当前库里已有、且不在新集合里的关联。 */
  readonly removed: readonly string[]
  /** 新集合里还没有的关联。 */
  readonly added: readonly string[]
  /** 需要 UPDATE `system_menu` 的元素（提交了可识别键）。 */
  readonly menuUpdates: readonly MenuWriteItem[]
  /**
   * 计入 `data` 的「被改写元素个数」。
   *
   * **不是** {@link MenusWritePlan.menuUpdates} 的长度之外的任何东西：`counted`
   * 为真的元素才计，且一个元素只计 1（不管带几个键）。实测依据见文件头第一节。
   */
  readonly rewritten: number
}

/**
 * 算出 `menus` 的三态后果。
 *
 * 为什么先读再算，而不是「先全删再全插」：`data` 的公式要把**新增**和**解除**
 * 分开计数（`1 + added + removed`），全删全插算不出来。而且那样每条关联都会
 * 被删了重插，在 204 条的角色上无谓地放大事务。
 *
 * 读旧集合时不加租户过滤：`role_menu_mapping` 没有 `tenant_id` 列，关联的归属
 * 由角色决定（角色已经过 `requireMutable` 的租户校验）。
 *
 * ## `added` **保留重复**
 *
 * `added` 用 `items.filter(...)` 而不是「`new Set(items.map(id))` 再差集」：
 * 前者让重复 id 在 `INSERT` 里出现两次、撞 `(role_id, menu_id)` 主键 → 500
 * （JVM `create` 的实测行为，`wp51-B`）。用 `Set` 会**静默去重**，那个 500
 * 就永远测不到 —— 而「前端重复勾选」在两端本该表现一致。
 *
 * 去重是**调用方**的选择：`update` 与 `upsert`(已有行) 先过 {@link dedupeMenus}
 * （JVM 在那两条路径上合并），`create` 与 `upsert`(新建) 不去重（→ 500）。
 *
 * `removed` 仍是差集：它算的是「库里已有、新集合里没有」，重复 id 对它无意义
 * （同一对关联只可能删一次）。
 */
async function menusWritePlan(
  manager: EntityManager,
  roleId: string,
  items: readonly MenuWriteItem[],
): Promise<MenusWritePlan> {
  const existing = await repoOf(manager, MAPPING_ENTITY)
    .createQueryBuilder(MAPPING_ALIAS)
    .select([])
    // 别名显式给：`CAST(... AS TEXT)` 的默认别名是整段表达式，`row.menu_id` 取不到。
    .addSelect(`CAST(${MAPPING_ALIAS}.menuId AS TEXT)`, 'menu_id')
    .where(`${MAPPING_ALIAS}.roleId = :roleId`, { roleId: bindId(roleId) ?? roleId })
    .getRawMany<{ menu_id: unknown }>()
  const current = new Set(existing.map((row) => String(row.menu_id)))
  const next = new Set(items.map((item) => item.id))
  const removed = [...current].filter((id) => !next.has(id))
  // 保留重复：见上面的 `added` 一节。不能退化成 `[...next]` —— 那会去重。
  const added = items.map((item) => item.id).filter((id) => !current.has(id))
  const menuUpdates = items.filter((item) => item.counted)
  return { removed, added, menuUpdates, rewritten: menuUpdates.length }
}

/**
 * 落 {@link MenusWritePlan}，返回**被改写的元素个数**（不含关联变更）。
 *
 * 关联的插入用一条多值 `INSERT`：单角色最多 204 条，逐条往返在远端库上是
 * 204 个 RTT；一条 `VALUES (?,?),(?,?),…` 只有 1 个。参数个数上限（PG 是 65535）
 * 在这里是 408，远低于上限。
 *
 * 返回值**刻意不含** `removed.length` / `added.length`：调用方（`update`）要按
 * `1 + 新增 + 解除 + 改写` 自己拼，这里再带上一次就会重复计数。
 *
 * `added` 的顺序**就是** `items` 的顺序，且**可能含重复 id**（见
 * {@link menusWritePlan} 的 `added` 一节）—— 重复的那几行会在这一条多值
 * `INSERT` 里自己撞主键，那个 500 是 `create` 该有的行为，由调用方决定要不要
 * 先过 {@link dedupeMenus}。
 */
async function applyPlan(
  manager: EntityManager,
  roleId: string,
  plan: MenusWritePlan,
): Promise<number> {
  const repo = repoOf(manager, MAPPING_ENTITY)
  if (plan.removed.length > 0) {
    // `In([...])` 的空集合由上面的 `length > 0` 守住（`IN ()` 在 PostgreSQL 上是
    // 语法错误、在 sql.js 上静默回空集，两种方言语义不同）。
    await repo.delete({
      roleId: bindId(roleId) ?? roleId,
      menuId: In(plan.removed.map((menuId) => bindId(menuId) ?? menuId)),
    })
  }
  if (plan.added.length > 0) {
    // 一条多值 `INSERT`：单角色最多 204 条，逐条往返在远端库上是 204 个 RTT。
    // **保留重复**（见 `menusWritePlan` 的 `added` 一节）：重复的那几行会在这一条
    // 语句里自己撞 `(role_id, menu_id)` 主键，那个 500 是 `create` 该有的行为。
    await repo.insert(plan.added.map((menuId) => ({
      roleId: bindId(roleId) ?? roleId,
      menuId: bindId(menuId) ?? menuId,
    })))
  }
  await rewriteMenus(manager, plan.menuUpdates)
  return plan.rewritten
}

/** `create` / `upsert` 用：不关心返回值，只要三态生效。 */
async function applyMenusWrite(
  manager: EntityManager,
  roleId: string,
  items: readonly MenuWriteItem[],
): Promise<void> {
  const plan = await menusWritePlan(manager, roleId, items)
  await applyPlan(manager, roleId, plan)
}

/**
 * 把 `menus` 元素里的标量写回 `system_menu`。
 *
 * 一条 `UPDATE` 一行：不同元素带的列不同（有的只带 `name`、有的带 `sort` + `visible`），
 * 拼成一条 `CASE` 会让 SQL 变成 13 个 `CASE` 分支的怪物，而这里最多几十行。
 *
 * ## `update_time` 总是跟着刷新
 *
 * `BaseUpdateTimeDraftInterceptor` 在**任何一次保存**时写 `update_time` ——
 * 即使值一个都没变（实测 `name` 提交同值也推进），甚至一个可写列都没有
 * （`children: []`、`createTime` 墓碑：`wp60` / `wp65-A` 都实测 `update_time` 刷新）。
 * 所以「计入 `data`」就等于「发一条至少带 `update_time` 的 UPDATE」。
 *
 * ## 目标行不存在
 *
 * 分两种，**故意不对称**：
 *
 * - 元素带**可写列** → 500。实测（`wp55-D`）：悬挂 id + `name` / `sort` /
 *   `parent` / `createTime` / `creator` 全是 500 —— Jimmer 要落列时才发现目标不在。
 * - 元素只带**不写列的键**（NOT NULL 列给了 `null`、`createTime` / `children`）→
 *   不发 UPDATE，`affected = 0`，不报错。实测 `wp63-B`：悬挂 + `name:null` /
 *   `sort:null` 是 **200**。
 *
 * 第二条是**有意偏离**的三处之一：JVM 在「悬挂 id + `createTime`」/
 * 「悬挂 id + `children:[]`」上会抛 500（那两条 Jimmer 也要碰目标实体），
 * TS 侧按「反正一个列都没写」放过。记账在 `migration-ledger.md` ——
 * 能发出这种请求的只有手写脚本：真实前端提交的菜单 id 一定来自
 * `getSimpleMenusList()`，必然存在。
 */
async function rewriteMenus(
  manager: EntityManager,
  items: readonly MenuWriteItem[],
): Promise<void> {
  const repo = repoOf(manager, MENU_ENTITY)
  const writeable = items.filter((item) => Object.keys(item.scalars).length > 0)
  if (writeable.length === 0) {
    // 只有「不写列」的计数键：仍然要碰 `update_time`（见上）。
    for (const item of items) {
      await repo.update({ id: bindId(item.id) ?? item.id }, { updateTime: currentTimestamp() })
    }
    return
  }
  // 先把所有 `parent_id` 目标一次性查出来，再做存在性判定 —— 逐元素查会变成 N+1，
  // 而单角色最多 204 条。
  const parents = await resolveParentTargets(manager, writeable)
  for (const item of items) {
    // 列名 → 属性名：`item.scalars` 的键是**列名**（`parent_id` / `keep_alive`…），
    // 而 `repo.update` 的部分更新对象要属性名，否则未知键会被静默丢掉。
    const patch: Record<string, unknown> = {}
    for (const [column, value] of Object.entries(item.scalars)) {
      if (column === 'parent_id') {
        patch.parentId = parents.resolve(value)
        continue
      }
      patch[MENU_PROPERTY_OF_COLUMN[column] ?? column] = value
    }
    // `update_time` 是 `BaseUpdateTimeDraftInterceptor` 写的：只要这一行被
    // 「保存」，它就会刷新。排在最后，与 JVM 的 SET 子句次序无关（列序不是契约）。
    patch.updateTime = currentTimestamp()
    const result = await repo.update({ id: bindId(item.id) ?? item.id }, patch)
    if (affectedOf(result) === 0) {
      // 带可写列的悬挂 id：JVM 是 500（`org.babyfish.jimmer...` 那一串）。
      // 用普通 `Error` 而不是业务码：它不是业务规则，是「这条数据不该存在」。
      throw new Error(`菜单 ${item.id} 不存在，无法改写`)
    }
  }
}

/**
 * `parent_id` 的目标解析：查不到（或为 `0`）一律写 NULL。
 *
 * JVM 的行为见文件头第四节：`parent` 是 `@ManyToOne`，Jimmer 先按 id 找目标，
 * 找不到就把关联判成 `null` —— 而 `role_menu_mapping` 与 `system_menu.parent_id`
 * 都是 FAKE 外键，没有约束会拦。实测（`wp59-A` / `wp58-B`）：
 * `parent:{"id":88888888}` → `parent_id` 变 **NULL**（不是 88888888）。
 *
 * `0` 显式当「未设置」（`parent:{"id":0}` / `parentId:0` 实测都写 NULL）：
 * 这是 Yudao/低代码侧「没有上级」的约定值，虽然库里也没有 id=0 的菜单，
 * 但把它写成显式分支能避免「将来有人真的插了 id=0」时语义反转。
 */
async function resolveParentTargets(
  manager: EntityManager,
  items: readonly MenuWriteItem[],
): Promise<{ resolve(value: unknown): string | null }> {
  const requested = new Set<string>()
  for (const item of items) {
    const value = item.scalars.parent_id
    if (typeof value === 'string' && value !== '0') {
      requested.add(value)
    }
  }
  if (requested.size === 0) {
    return { resolve: () => null }
  }
  const ids = [...requested]
  const rows = await repoOf(manager, MENU_ENTITY)
    .createQueryBuilder(MENU_ALIAS)
    .select([])
    .addSelect(`CAST(${MENU_ALIAS}.id AS TEXT)`, 'id')
    .where(`${MENU_ALIAS}.id IN (:...parentIds)`, { parentIds: ids })
    .getRawMany<{ id: unknown }>()
  const existing = new Set(rows.map((row) => String(row.id)))
  return {
    resolve(value: unknown): string | null {
      if (typeof value !== 'string' || value === '0') {
        return null
      }
      return existing.has(value) ? value : null
    },
  }
}

/** `optionalTrim()?.let` 语义：`null` / 空串 / 全空白都是「没给」。 */
function trimmedOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

/**
 * 当前时间，`YYYY-MM-DD HH:MM:SS`（不带毫秒、不带时区）。
 *
 * 两种方言的列都是 `timestamp without time zone`，JVM 用
 * `LocalDateTime.now()` 写 `2026-11-20 14:18:08` 这种格式。带毫秒或 `T` 分隔符会
 * 存进去但对拍时逐字节不同（读侧 `dateTimeText` 会把它截断，于是
 * 「库里不同、响应相同」，排查时极难看出）。
 *
 * 用**本地时间**而不是 UTC：JVM 的容器 `TZ=Asia/Shanghai`，而
 * `LocalDateTime.now()` 取的就是本地时间。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
