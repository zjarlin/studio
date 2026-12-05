# 真实入口与依赖（逐文件清单）

> 从包根 `AGENTS.md` 迁出：前端半边与后端半边的每个文件、它对齐的 Kotlin 来源，
> 以及不可合并的边界（三个 `routeApp`、共用的入参/出参转换、锁端口）。

本包未发布，以仓库路径 `packages/system/system-user` 和 workspace 依赖使用。

前端半边：

- `@zjarlin/system-user-ui/shared` 导出 `HOST_USER` 与 `HostUserPort`；`./cordis-plugin` 提供实现。

- [pages.ts](../pages.ts)：`import.meta.glob('./frontend/views/system/**/index.vue')`，只覆盖
  `system/<模块>/index.vue`；`frontend/views/Profile/` 不进入页面表（宿主用 props 装配）。
- [frontend/views/system/menu/README.md](../frontend/views/system/menu/README.md)：视图管理页的
  「视图 ≠ 侧栏菜单」、根节点 `parentId` 两套标记与 `menu-parent.mjs` 的纯函数边界。
- [frontend/components/sidebar-menu-host/README.md](../frontend/components/sidebar-menu-host/README.md)：
  侧栏右键与拖拽排序的**装配端口**（`SidebarMenuAdminLayer.vue` + `useSidebarMenuSort.ts`），
  由 `frontend/layout-plugin.ts` 注册到 `@zjarlin/layout` 的两个扩展点。分层：通用弹层在
  `@ui-kit/components/context-menu`（定位 / 关闭 / 命令键回传，不认识菜单），菜单权限与命令键在
  本包 `useSidebarMenuAdmin.ts`。`SidebarContextMenuItem` / `SidebarMenuRef` 只是
  `ContextMenuItem` / `MenuNodeData` 的别名，**不要**重新声明字段，也不要另建转导出入口。
- 接口不直接 import：页面统一 `const { user: userService } = resolveSystemServices()`，
  传输与实现都来自宿主注入的 `SystemServices`。从 `@ui-kit/system-services/system/**` 只允许
  `import type` 与纯常量；运行期调用统一经注入的 service。
- 通用组件来自 `@zjarlin/ui-kit`，DI 入口来自 `@ui-kit/system-services/services`；两者都是
  `peerDependencies` 且标了 `optional`（**不要**挪进 `dependencies`，见下）。

后端半边（`backend/`）：

- [backend/contract.ts](../backend/contract.ts)：`MenuCatalog` / `MenuDeclaration` / `MenuRow` /
  `MenuMetadataRow` / `MenuCatalogDb{Connection,Session,QueryResult}` / `MenuCatalogApi`。
  字段名与前端 `virtual:page-catalog` 产物、Kotlin `MenuCatalog` **三处逐字一致**。
- [backend/catalog.ts](../backend/catalog.ts)：纯逻辑——`validateCatalog`、`stableMenuId`、
  `captureOverrides`、`declarationValues` / `menuRowValues`、`ownKeyOf*`、`legacyMenusOf`、
  `normalizeComponent` / `trimSlashes`。
- [backend/service.ts](../backend/service.ts)：`MenuCatalogService`（认领、物化、保活、重复行清理、
  PG/SQLite 双 upsert）。
- [backend/hierarchy.ts](../backend/hierarchy.ts)：纯逻辑——`buildMenuTree`、`buildMenuBreadcrumb`、
  `validateMenuParentChange`、`isMenuEnabled`。逐条对齐 Kotlin
  `MenuHierarchy.kt`，**不碰数据库**（输入已按 `sort ASC, id ASC` 排好）。
- [backend/menu-read.ts](../backend/menu-read.ts)：`MenuReadService` —— `/system/menu` 读侧
  （`list` / `simple-list` / `list-all-simple` / `tree` / `breadcrumb`），对齐
  Kotlin `MenuServiceImpl` 的五个读方法 + `MenuHierarchy.kt`。
- [backend/dept-read.ts](../backend/dept-read.ts)：`DeptReadService` —— `/system/dept` 读侧
  （六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、`POST list-by-condition`），
  对齐 Kotlin `PersistentCrudOperations` 的四个读方法 + `DepartmentServiceImpl` 的
  `findTree` / `findBreadcrumb` + 契约 `MODEL:systemDept` 的 `fetchPaths` / `queryFields`。
- [backend/dept-hierarchy.ts](../backend/dept-hierarchy.ts)：纯逻辑——`buildDeptTree`、
  `buildDeptBreadcrumb`、`validateDeptParentChange`。逐条对齐 Kotlin
  `DepartmentHierarchy.kt` 与 `DepartmentServiceImpl.validateDepartmentParentChange`，
  **不碰数据库**（输入已按 `sort ASC, id ASC` 排好）。
- [backend/role-read.ts](../backend/role-read.ts)：`RoleReadService` —— `/system/role` 读侧
  （六个 `SIMPLE_LIST` 别名含 GET 版 `list-by-condition`、`page`、`get`、
  `POST list-by-condition`），对齐 Kotlin `PersistentCrudOperations` 的四个读方法 +
  `RoleServiceImpl.findPage` + `SystemRoleController.toRolePageQuery()` + 契约
  `MODEL:systemRole` 的 `fetchPaths = ['menuIds']` / `queryFields`。
- [`@zjarlin/system-api/backend` 的 `legacy-conditions`](../../system-api/backend/legacy-conditions.ts)
  （原 `backend/legacy-conditions.ts`，已上收到 system-api）：入参转换的**共用**规则 ——
  `queryFields` 的 `parameterConditions` / `parameterValues`（逗号切分、`name[]` 回退）、
  `buildCondition` 的 `entityConditions`（`ilike` 不转义、`Set<Long>` 集合相等）、
  `queryDateTimeRange`（`createTime` 区间）。部门与角色共用一份，**改一处两边一起变是故意的**。
- [`@zjarlin/system-api/backend` 的 `legacy-rows`](../../system-api/backend/legacy-rows.ts)
  （原 `backend/legacy-rows.ts`，已上收到 system-api）：出参序列化的共用规则 ——
  `optional`（`undefined` → 键缺失）、`optionalText` / `optionalInt` / `boolOf` /
  `dateTimeText`（截到秒、按本地墙钟）。部门与角色共用。
- [backend/dept-write.ts](../backend/dept-write.ts)：`DeptWriteService` —— `/system/dept` 的
  **通用 CRUD 写侧**（`create` / `upsert` / `update` / `delete` / `delete-list`），翻译
  Kotlin `PersistentCrudOperations` 的五个方法 + `MetadataValidatedCrudMutationImpl`
  的契约校验 + `SystemDeptCrudMutationImpl.beforeDelete` 的级联删用户。字段表**不硬编码**：
  读 `lowcode_runtime_contract` 的 `MODEL:systemDept`（`LowcodeContractResolver`）。
  响应是 `modifiedEntity`（草稿）而**不是**回读整行，`data` 是整棵对象图的 DML 行数之和。
  `update` / `upsert`(已有行) 的三列覆盖与直觉相反，改它之前先看 `deptPatchOf` 的注释表：
  `tenant_id` / `updater` 被 `withWriteContext` 恒覆盖成上下文、`creator` 只在 `create`
  被覆盖（所以 `update` 上 `creator` / `creatorId` 会写进主行）。
- [backend/menu-write.ts](../backend/menu-write.ts)：`MenuWriteService` —— `/system/menu` 的
  **通用 CRUD 写侧**（`create` / `upsert` / `update` / `delete` / `delete-list`），翻译
  `PersistentCrudOperations` 的五个方法 + 契约校验（`MODEL:systemMenu`）+ `MenuOverrides.record`。
  菜单**没有 `tenant_id`**，写路径不加任何租户谓词。三处最容易写错的：
  ① `parent` 链的判据是「这一层有没有内容」（`dirty = scalars.size > 0 || parent 已提交 ||
  children 已提交`），提交了自己的 `parent` 的非末端层即使只给 `{id}` 也整行写一次；
  ② `children` 是完整替换集且 `children: []` 在目标有子时也是 500，三种 500 读**写前**快照；
  ③ `update` 的 `parentId: 0` 真落 0，而 `change-parent` 的 `0` 是归根（写 NULL）。
  校验与写入是两趟（`assertParentChain` / `writeParentChain`，`assertChildren` /
  `writeChildren`），`parent.children` 的校验压过根 `children` 的校验。
- [backend/menu-write-view.ts](../backend/menu-write-view.ts)：`modifiedEntity` 的键序与
  「加载过」三态（键缺失 / 裸 id 字符串 / 内联对象）。**不是**读侧那三份视图。
- [backend/menu-overrides.ts](../backend/menu-overrides.ts)：`recordMenuOverrides` ——
  `MenuOverrides.record` 的 TS 版，`overrides = previous + submitted`、同时重写 `applied`。
  只对**根实体**调一次；`component` / `componentName` 在白名单外。
- [backend/menu-tree-write.ts](../backend/menu-tree-write.ts)：`MenuTreeWriteService` ——
  `change-parent` / `move` 两条手写端点。`dropType` 先于存在性、`source` 先于 `target`；
  重排把整层压成 `1..n` 且**顺序没变也照样全写**；两条都不碰 `updater` / `creator` / `create_time`。
- [backend/route.ts](../backend/route.ts)：`menuRouteApp(read, catalog, write?, treeWrite?)` 装
  菜单读侧、目录同步、通用 CRUD 写侧与树写侧；
  `deptRouteApp(read, treeWrite, crud?)` 装部门读侧、树移动与通用 CRUD 写侧；
  `roleRouteApp(read, write)` 装角色读写。
  三者 `routeKey` 不同（`/system/menu` / `/system/dept` / `/system/role`），**不要合并**：
  合了之后任一侧的 `NOT_HANDLED` 都会落到另一侧的兜底上。
  `deptRouteApp` 的第三个参数与 `menuRouteApp` 的后两个参数都**可选**：不传时那些路由仍然
  注册（`app.routes` 反查得到），只是调用即抛 —— 比「路由悄悄消失」好，后者会让匿名探测
  靠 404/401 的差别把端点表读出来。
- [backend/access.ts](../backend/access.ts) / [backend/parameters.ts](../backend/parameters.ts)：
  REST 路由共用的准入判定与入参解析（文案是契约，分散写必然漏改）。
- [backend/lock.ts](../backend/lock.ts)：`MenuCatalogLock` 端口、`DatabaseMenuCatalogLock`（转发 `Db.tryLock`）
  与 `supportsRowLock(dialect)`。锁的能力面只有一位，宿主绑 `new DatabaseMenuCatalogLock(grmDb)`。
