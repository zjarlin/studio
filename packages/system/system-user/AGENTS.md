# 用户与权限包 Agent 指南

## 适用场景与职责边界

系统管理域的用户、部门、角色、菜单**页面**，个人中心组件，可跨宿主装配的侧栏菜单快捷管理件，
以及后端的菜单目录同步与读写两侧（含 `MenuOverrides` 钩子）、部门读写两侧、角色读写和用户偏好。
对应 Kotlin `studio/lib/system/user`（`SystemMenuController`、`MenuService`、
`MenuHierarchy.kt`、`SystemDeptController`、`DepartmentServiceImpl`、
`DepartmentHierarchy.kt`、`SystemRoleController`、`RoleServiceImpl`、`menu/` 五个文件）。

**不含**：用户通用 CRUD、认证与会话、迁移与建表、HTTP 服务与响应信封。
菜单目录同步只处理「声明 → 菜单行」的物化与人工覆盖持久化，**不是**菜单编辑页的后端
（那个在 `MenuWriteService`）。只剩角色 Excel 端点未迁移。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-user` 和 workspace 依赖使用。

前端半边：

- `@zjarlin/system-user-ui/shared` 导出 `HOST_USER` 与 `HostUserPort`；`./cordis-plugin` 提供实现。

- [pages.ts](pages.ts)：`import.meta.glob('./frontend/views/system/**/index.vue')`，只覆盖
  `system/<模块>/index.vue`；`frontend/views/Profile/` 不进入页面表（宿主用 props 装配）。
- [frontend/views/system/menu/README.md](frontend/views/system/menu/README.md)：视图管理页的
  「视图 ≠ 侧栏菜单」、根节点 `parentId` 两套标记与 `menu-parent.mjs` 的纯函数边界。
- [frontend/components/sidebar-menu-host/README.md](frontend/components/sidebar-menu-host/README.md)：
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

- [backend/contract.ts](backend/contract.ts)：`MenuCatalog` / `MenuDeclaration` / `MenuRow` /
  `MenuMetadataRow` / `MenuCatalogDb{Connection,Session,QueryResult}` / `MenuCatalogApi`。
  字段名与前端 `virtual:page-catalog` 产物、Kotlin `MenuCatalog` **三处逐字一致**。
- [backend/catalog.ts](backend/catalog.ts)：纯逻辑——`validateCatalog`、`stableMenuId`、
  `captureOverrides`、`declarationValues` / `menuRowValues`、`ownKeyOf*`、`legacyMenusOf`、
  `normalizeComponent` / `trimSlashes`。
- [backend/service.ts](backend/service.ts)：`MenuCatalogService`（认领、物化、保活、重复行清理、
  PG/SQLite 双 upsert）。
- [backend/hierarchy.ts](backend/hierarchy.ts)：纯逻辑——`buildMenuTree`、`buildMenuBreadcrumb`、
  `validateMenuParentChange`、`isMenuEnabled`。逐条对齐 Kotlin
  `MenuHierarchy.kt`，**不碰数据库**（输入已按 `sort ASC, id ASC` 排好）。
- [backend/menu-read.ts](backend/menu-read.ts)：`MenuReadService` —— `/system/menu` 读侧
  （`list` / `simple-list` / `list-all-simple` / `tree` / `breadcrumb`），对齐
  Kotlin `MenuServiceImpl` 的五个读方法 + `MenuHierarchy.kt`。
- [backend/dept-read.ts](backend/dept-read.ts)：`DeptReadService` —— `/system/dept` 读侧
  （六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、`POST list-by-condition`），
  对齐 Kotlin `PersistentCrudOperations` 的四个读方法 + `DepartmentServiceImpl` 的
  `findTree` / `findBreadcrumb` + 契约 `MODEL:systemDept` 的 `fetchPaths` / `queryFields`。
- [backend/dept-hierarchy.ts](backend/dept-hierarchy.ts)：纯逻辑——`buildDeptTree`、
  `buildDeptBreadcrumb`、`validateDeptParentChange`。逐条对齐 Kotlin
  `DepartmentHierarchy.kt` 与 `DepartmentServiceImpl.validateDepartmentParentChange`，
  **不碰数据库**（输入已按 `sort ASC, id ASC` 排好）。
- [backend/role-read.ts](backend/role-read.ts)：`RoleReadService` —— `/system/role` 读侧
  （六个 `SIMPLE_LIST` 别名含 GET 版 `list-by-condition`、`page`、`get`、
  `POST list-by-condition`），对齐 Kotlin `PersistentCrudOperations` 的四个读方法 +
  `RoleServiceImpl.findPage` + `SystemRoleController.toRolePageQuery()` + 契约
  `MODEL:systemRole` 的 `fetchPaths = ['menuIds']` / `queryFields`。
- [backend/legacy-conditions.ts](backend/legacy-conditions.ts)：入参转换的**共用**规则 ——
  `queryFields` 的 `parameterConditions` / `parameterValues`（逗号切分、`name[]` 回退）、
  `buildCondition` 的 `entityConditions`（`ilike` 不转义、`Set<Long>` 集合相等）、
  `queryDateTimeRange`（`createTime` 区间）。部门与角色共用一份，**改一处两边一起变是故意的**。
- [backend/legacy-rows.ts](backend/legacy-rows.ts)：出参序列化的共用规则 ——
  `optional`（`undefined` → 键缺失）、`optionalText` / `optionalInt` / `boolOf` /
  `dateTimeText`（截到秒、按本地墙钟）。部门与角色共用。
- [backend/dept-write.ts](backend/dept-write.ts)：`DeptWriteService` —— `/system/dept` 的
  **通用 CRUD 写侧**（`create` / `upsert` / `update` / `delete` / `delete-list`），翻译
  Kotlin `PersistentCrudOperations` 的五个方法 + `MetadataValidatedCrudMutationImpl`
  的契约校验 + `SystemDeptCrudMutationImpl.beforeDelete` 的级联删用户。字段表**不硬编码**：
  读 `lowcode_runtime_contract` 的 `MODEL:systemDept`（`LowcodeContractResolver`）。
  响应是 `modifiedEntity`（草稿）而**不是**回读整行，`data` 是整棵对象图的 DML 行数之和。
  `update` / `upsert`(已有行) 的三列覆盖与直觉相反，改它之前先看 `deptPatchOf` 的注释表：
  `tenant_id` / `updater` 被 `withWriteContext` 恒覆盖成上下文、`creator` 只在 `create`
  被覆盖（所以 `update` 上 `creator` / `creatorId` 会写进主行）。
- [backend/menu-write.ts](backend/menu-write.ts)：`MenuWriteService` —— `/system/menu` 的
  **通用 CRUD 写侧**（`create` / `upsert` / `update` / `delete` / `delete-list`），翻译
  `PersistentCrudOperations` 的五个方法 + 契约校验（`MODEL:systemMenu`）+ `MenuOverrides.record`。
  菜单**没有 `tenant_id`**，写路径不加任何租户谓词。三处最容易写错的：
  ① `parent` 链的判据是「这一层有没有内容」（`dirty = scalars.size > 0 || parent 已提交 ||
  children 已提交`），提交了自己的 `parent` 的非末端层即使只给 `{id}` 也整行写一次；
  ② `children` 是完整替换集且 `children: []` 在目标有子时也是 500，三种 500 读**写前**快照；
  ③ `update` 的 `parentId: 0` 真落 0，而 `change-parent` 的 `0` 是归根（写 NULL）。
  校验与写入是两趟（`assertParentChain` / `writeParentChain`，`assertChildren` /
  `writeChildren`），`parent.children` 的校验压过根 `children` 的校验。
- [backend/menu-write-view.ts](backend/menu-write-view.ts)：`modifiedEntity` 的键序与
  「加载过」三态（键缺失 / 裸 id 字符串 / 内联对象）。**不是**读侧那三份视图。
- [backend/menu-overrides.ts](backend/menu-overrides.ts)：`recordMenuOverrides` ——
  `MenuOverrides.record` 的 TS 版，`overrides = previous + submitted`、同时重写 `applied`。
  只对**根实体**调一次；`component` / `componentName` 在白名单外。
- [backend/menu-tree-write.ts](backend/menu-tree-write.ts)：`MenuTreeWriteService` ——
  `change-parent` / `move` 两条手写端点。`dropType` 先于存在性、`source` 先于 `target`；
  重排把整层压成 `1..n` 且**顺序没变也照样全写**；两条都不碰 `updater` / `creator` / `create_time`。
- [backend/route.ts](backend/route.ts)：`menuRouteApp(read, catalog, write?, treeWrite?)` 装
  菜单读侧、目录同步、通用 CRUD 写侧与树写侧；
  `deptRouteApp(read, treeWrite, crud?)` 装部门读侧、树移动与通用 CRUD 写侧；
  `roleRouteApp(read, write)` 装角色读写。
  三者 `routeKey` 不同（`/system/menu` / `/system/dept` / `/system/role`），**不要合并**：
  合了之后任一侧的 `NOT_HANDLED` 都会落到另一侧的兜底上。
  `deptRouteApp` 的第三个参数与 `menuRouteApp` 的后两个参数都**可选**：不传时那些路由仍然
  注册（`app.routes` 反查得到），只是调用即抛 —— 比「路由悄悄消失」好，后者会让匿名探测
  靠 404/401 的差别把端点表读出来。
- [backend/access.ts](backend/access.ts) / [backend/parameters.ts](backend/parameters.ts)：
  REST 路由共用的准入判定与入参解析（文案是契约，分散写必然漏改）。
- [backend/lock.ts](backend/lock.ts)：`MenuCatalogLock` 端口、`DatabaseMenuCatalogLock`（转发 `Db.tryLock`）
  与 `supportsRowLock(dialect)`。锁的能力面只有一位，宿主绑 `new DatabaseMenuCatalogLock(grmDb)`。

## 维护规则

- **同一能力只有一份实现。** 认领/保活/覆盖判据全在 `service.ts` 与 `catalog.ts`；
  宿主 `backend-ts/src/index.ts` 只做装配。发现宿主里有第二份同形逻辑，先收敛再改 bug。
- **`normalizeComponent` / `trimSlashes` 不许再写第二份。** 它们曾被 `service.ts` 与 `catalog.ts`
  各存一份，一旦在某个边界（例如大写 `.VUE`）分叉，种子里的旧 component 就永远认不回来，
  每次同步都会按新编号再插一行重复菜单。`matchesLegacyPage(declaration, menu)` 的参数顺序
  是「声明在前」——它与 `matchesLegacyDirectory` 相反，改之前先读签名。
- **`ownKeyOfMetadataRow` 必须逐字照 Kotlin `substringAfter`**：冒号不足两段时返回**整串**，
  不是空串。返回空串会让几条格式异常的历史元数据行落到同一个 `''` 上互相认领、互相覆盖。
  `tests/catalog.test.ts` 钉住 6 个边界。
- **鉴权在解析请求体之前。** 非管理员不该触发 JSON 解析，更不该借「`JSON 格式非法` vs
  `只有平台管理员可以安装菜单声明`」的文案差异探出端点的存在性。判据是**角色**
  （`super_admin`）而不是权限码：权限码来自这次同步要写的菜单集合，用它做门槛会形成
  「没有菜单就装不了菜单」的死锁。
- **角色模块的次序是「路由匹配 → 鉴权 → 参数解析」，三段缺一不可。**
  `handle()` 第一步判 `path` 是否在 `ROLE_ROUTES`（17 条：写侧 5 + `get` / `page` /
  POST `lbc` / Excel 3 + 6 别名）里，不在就 `NOT_HANDLED` → 404；命中之后**一律**
  `requirePrincipal(context)`；然后才解析参数、读请求体。
  ⚠️ 「Ktor 的鉴权拦截器在 `routing` 之前跑」是**错的**：`RestPermissionAuthorization`
  挂的是 `AuthenticationChecked`，发生在**路由树选中叶子之后**。182 实测两条对照：
  `GET /system/role/no-such` 匿名是 **404**（没命中路由，拦截器根本没跑），而
  `GET /system/role/list?status=abc` 是 **401**（鉴权早于参数）。我一开始按错误结论
  把 `requirePrincipal` 放函数第一句，对拍立刻打出 `/no-such` 401 vs JVM 404。
  未迁移的写侧**要**列进 `ROLE_ROUTES`：它们在 Kotlin 侧是按 `enabledOperations`
  真装上的路由，匿名打过去是 401 —— 让人靠 401/404 差别探出「哪个端点还没迁」就是泄露。
  适配器在各模块统一执行匹配和鉴权。声明的未迁移端点依旧先鉴权。
- **REST 载荷要做运行时形状校验。** `as MenuCatalog` 在类型上成立、运行时不检查，
  `{"menus": {}}` 会一路走到 `.map()` 上炸成 TypeError → 500，而它本该是 400。
  形状错误统一 `请求体缺失、格式错误或 Content-Type 不受支持`（Kotlin 侧由 Ktor
  `ContentTransformationException` 翻成这句）。标量字段按 Jackson `ALLOW_COERCION_OF_SCALARS`
  收下（`{"name": 1}` → `"1"`），否则 JVM/TS 两侧在同一份载荷上会分叉。
- **同步载荷要做形状校验，不要放过多余键。** 多出来的键会被原样写进 `defaults` JSON，
  下次同步就当成「人工覆盖」，一份前端升级能让全站菜单显隐错乱。
- **未迁移端点回 `NOT_HANDLED`（→ 404），不要注册空实现。** 菜单的
  `change-parent` / `move` / CRUD 回 404（`请求地址不存在`），而不是返回 `false` 或 `[]` ——
  前者让拖拽「安静地无效」，后者让侧栏安静地变空，两种都会把排查引向数据。
- **部门读侧有三份 `parent` 形状，比菜单更绕，更不要「顺手统一」。** 同一个
  `parent_id` 在三条序列化路径上给出三种结果，全部 182 实测：
  | 端点 | `parent` | `parentId`（`parent_id = 0` 那行） |
  | --- | --- | --- |
  | 六个别名 / `page` / `get` / `POST lbc` | **内联对象**（标量 + `status_dictText`） | `null`，且 `parent` 键**缺失** |
  | `tree` / `breadcrumb` | **裸 id 字符串**（`"0"` 原样） | `"0"` |
  根因是两条序列化路径：`buildResponseFetcher` 把 `fetchPaths` 的 `parentId` 规范化成
  `parent.id` 但父级同时带 `allScalarFields()`，于是 `parent` 是对象；`tree` 走
  `findAllBlocking()` + `withChildren`（`Internal.produce` **重建**实体），父级退化成
  只剩外键值，于是 `parent` 直出字符串。`parentId` / `personInChargeId` 两个 id 视图
  **恒在**（值可为 `null`），这是 `AssociationIdPropertyWriter` 总写；其余可空列是
  `NON_NULL` 语义、`null` 时整个键不出现。两套规则并存，别把 `<name>Id` 也判成「null 即缺键」。
- **`tree` / `breadcrumb` 的 `leafFlag` 是算出来的。** `withChildren` 会把它覆写成
  `children.isEmpty()`，不再读库里那一列。所以 `breadcrumb` 的每个节点都是 `true`
  （`children` 清空），`tree?keyword=` 剪枝后链上节点反映的是**剪枝后**有没有子节点。
  用库里那一列会让「加了下级但没人回写 `leaf_flag`」的部门在树上画成叶子、再也展不开。
- **角色读侧有两条互不相同的条件路径，同一个参数名在两个入口上的语义相反。**
  `RoleServiceImpl.findPage` 只认 `name` / `code`(**ilike**) / `status` / `createTime` 四组，
  契约 `queryFields` 里的 `dataScope` / `remark` / `sort` / `type` 在 `page` 上**完全被忽略**；
  而六个别名走 `buildParameterCondition`，七个条件全生效、`code` 是 **EQ**。
  182 实测：`/list?code=super` 回 `[]`，`/page?code=super` 回 `['1']`；
  `/list?dataScope=1` 回 `['1','3']`，`/page?dataScope=1` 回全 4 行。
  写成「page 少写了几行」去补全，两侧会一起错。
- **角色 `page` 的排序是 `sort ASC, id ASC`**，与部门的 `id DESC` 相反；
  `POST list-by-condition` **仍是** `id DESC`（那条走通用实现）；`simple-list` 一族**没有
  `ORDER BY`**。三处分页/排序列各不同，其中只有 `simple-list` 的行序不是契约（见下）。
- **`menus` 的数组顺序是物理堆顺序，不是契约也不是授权顺序。** 实现照抄 Jimmer：
  一条 `IN` 查 `role_menu_mapping`、一条 `IN` 查 `system_menu`（**不带 `ORDER BY`**），
  然后按**菜单查询返回的顺序**过滤每个角色的子集。182 上 PG 堆顺序与 `ctid` 逐行相同，
  SQLite 上是 rowid 序（`id INTEGER PRIMARY KEY` 是 rowid 别名），两者不同但各自稳定。
  所以测试的期望值要取「同一条 SELECT 在这个连接上的输出」，**不能写死数组**；
  加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
- **`dataScopeDeptIds` 的相等判定是集合相等**（`legacy-conditions.ts` 的
  `canonicalLongSet`：元素截断 → 去重 → 升序 → 逗号连接）。182 实测换序、带重复、
  字符串元素、`112.9` 都命中；多一个 / 少一个 / 空数组都是 0 行。用 PG 原生的
  `jsonb =` 或 `@>` + `<@` 互含都会给出不同结论。
- **`page` 的四个分支顺序就是契约。** `pageSize ∈ {-1, 0, 2147483647}` → `pageNo < 1`
  → `pageSize < -1` → offset 越界。换顺序就换结果：`pageSize=0&pageNo=-5` 回 12 行
  （先命中 1），`pageSize=-2&pageNo=0` 回 `{list:[],total:"0"}` 不报错（先命中 2），
  `pageSize=-2&pageNo=1` 才是 400。`2147483647` 单独一支是因为 Jimmer 拿 `Int.MAX_VALUE`
  表示「不限」——`2147483646` 就是正常分页，差一就不同。
- **`POST list-by-condition` 与参数条件走的是两条不同路径。** `buildCondition`（实体当条件）
  里字符串属性一律 `ilike '%v%'`、`parentId` / `personInChargeId` 被
  `supportsEntityCondition()` 跳过（**给了也不过滤**，实测 `{"parentId":101}` 回全表）；
  `buildParameterCondition`（按 `queryFields`）里 `email` / `phone` 是 `EQ`、`parentId`
  真的过滤、报错名是 `id` 而不是参数名。两套语义写在一份实现里必然有一半对不上。
- **菜单读侧有三份形状，不要「顺手统一」。** 这是 182 真库上逐行数出来的：
  `list` 是**纯标量**（没有 `children` / `childrenIds`）；`tree` / `breadcrumb` 的节点
  两者都有、空也算 `[]`（`childrenIds` 是 `children` 的 id 视图，前端按需加载读它）；
  `simple-list` 只有 `id/name/parent/parentId`。原型差别来自 Kotlin 的 fetcher
  （`findList` 只 fetch `allScalarFields() + parent`，只有 `buildMenuTree` 走 `withChildren`）。
- **`parent` 的判据是「外键列有没有值」，不是「父级行在不在表里」。** 真库里 12 行
  `parent_id = 0` 全都回 `"parent": "0"`，而库里**没有 id = 0 的行**；`parent_id IS NULL`
  的 24 行则整个键缺失（1292 = 1268 + 24 逐行对得上）。要求父级真实存在会少回这 12 行，
  而它们正是「挂到 0 号根」的老菜单。
- **节点的键序要照抄，不能「在末尾补两个键」。** JVM 的树节点是
  `…, visible, [parent,] children, parentId, childrenIds` —— `children` / `parentId` /
  `childrenIds` 夹在标量之间（`status_dictText` 曾排在最后，随 `system_menu.status`
  一起消失，见迁移 `20261124.120000`）。`JSON.stringify` 保序，按字节比的对拍会因此分叉。
  `withChildrenIds` 是**重建**对象，不是展开追加。
- **`visited` 不能写成 `while (x && visited.add(id))`。** `Set.add` 返回 Set 本身（恒真），
  那个循环条件等于没有防护：历史数据带环时会**死循环**，表现为接口挂住、前端一直转圈。
  必须先 `has` 再 `add`。这条是被真红过的用例抓出来的（当时整个包的测试卡到超时）。
- **编号列在 SQL 里就 `CAST(id AS TEXT)`，排序子句写表限定列名。** 前者避免 sql.js 把
  int8 交成 JS number（越过 2^53 就永久丢精度）；后者避免 `ORDER BY id` 解析到
  `CAST(...) AS id` 这个**文本别名**、把数值序变成字典序（`'9…'` 排到 `'101…'` 后面）。
  两条都照抄 `system-foundation` 的读侧，那里已经在真库上踩过。
- **菜单编号对外一律十进制字符串。** 主键是 BIGINT（真库里有 `9000000000021`），
  JSON number 在 2^53 以上丢精度，而 `el-tree` 的 `node-key` 拿它做等值比较。
  `id` 上限是 `Number.MAX_SAFE_INTEGER`，不是 int32。
- **互斥跟着方言走，不在服务里分支方言。** `DatabaseMenuCatalogLock` 只转发
  `Db.tryLock(key, block)`：PostgreSQL 上是会话级 advisory lock（跨进程），sql.js 上是按
  **库句柄**分的进程内键集合。想改锁的行为去 `grm-db` 的驱动，不要在本包加第二份实现，
  也不要在 `service.ts` 里写 `if (dialect === 'postgres')`。
  - 为什么必须绑专属会话：会话级 advisory lock 挂在**连接**上。在 `transaction()` 里另发一条
    `pg_try_advisory_lock` 会把锁留在归还池的那条连接上 —— 第一次成功、之后永久拿不到。
  - 为什么是「拿不到就 `null`」而不是排队：同步要整表读写，等待会把一次并发变成长事务排队；
    用户可见行为是 `菜单目录正在同步，请重试`（400），这是契约不是实现细节。
  - `MENU_CATALOG_LOCK` token 留着的唯一用途是用例绑一把「永远占用」的假锁验证 400 分支；
    **实现只有一个**。
- **`component` / `componentName` 永远取源码**，人工覆盖在这两列上没有意义（改了也访问不到）。
- **声明里消失的菜单只停用，不删。** 有子菜单的重复行也不动——只删授权不删菜单会留下
  点不开的空壳，连带删子树等于替用户做了他没要求的破坏。
- `peerDependencies` 里的 `vue` / `element-plus` / `@zjarlin/ui-kit` 必须保持
  `peerDependenciesMeta.optional`：`bun142 install` 会在 workspace 里找不到 `ui-kit` 并报
  `error: Workspace dependency "@zjarlin/ui-kit" not found`。

## 验证与证据边界

本包没有自己的 `node_modules`，`tsc` 与 `bun` 都借宿主 workspace 的那一份（**用 `./node_modules/.bin/tsc`，不要 `bun x tsc`**）。需要 Bun 与数据库的用例在 182 执行：

```bash
cd /w/studio/packages/system/system-user && ./node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-user/tests
cd /w/backend-ts && bun142 test tests          # 含 tests/contracts/{menu,dept}.test.ts
```

- `tests/service.test.ts` 跑**真 sql.js 连接**，逐条对照 Kotlin `MenuCatalogPersistenceTest` 六个场景
  （认领旧 ID 与授权、换包接管、重复行合并、有孩子的重复行不动、移除只停用、重装保留覆盖、reset）。
- `tests/catalog.test.ts` 对照 `MenuCatalogTest` 的校验顺序与逐字文案。
- `tests/route.test.ts` 覆盖鉴权顺序、`NOT_HANDLED`、载荷形状错误与 `id` 解析；
  `menuIdOf` 的 2^53 边界有意义，别把它改成 int32。
- `tests/dept-read.test.ts` 跑真 sql.js，夹具逐字照抄 182 真库的 12 行部门 + 1 行 admin
  （`tests/support/dept.ts`）。断言里的 `10 行 / 9 行 / 3 行` 与 JVM 探针是同一个口径，
  换一份自造夹具就等于换了一套期望值 —— 「测试全绿但线上分叉」的经典来源。
- `tests/dept-hierarchy.test.ts` 是纯逻辑（分组、剪枝、成环、环校验），**完全不碰库**：
  真库里不存在的历史脏数据（孤儿、成环、`name` 为 null）在这里构造才有意义。
- `tests/role-read.test.ts` 跑真 sql.js，夹具逐字照抄 182 真库的 4 行角色 + 3 行菜单 +
  `role_menu_mapping`（`tests/support/role.ts`）。断言里的 `4 行`、`11 / 204 / 0 / 37 条授权`、
  `?name=管理` 回 `1,3` 与 JVM 探针同一个口径。**`menus` 的期望值必须现取不写死** ——
  它服从存储的物理顺序，PG 与 SQLite 不同（见维护规则里那条）。
- `tests/dept-write.test.ts` 跑真 sql.js，52 条：契约校验的属性次序、`modifiedEntity`
  的键集与键序、`parent` / `parentId` 的「后出现的赢」、`children` 的三种 500、
  `data` 的行数算法（0/1/2/7/8）、`UPDATE` 阶段的 `null` 折叠、级联删用户与整批回滚，
  以及两组**只有真 PostgreSQL 才现形**的回归钉：`withWriteContext` 的三列覆盖
  （`tenant_id` / `updater` 恒取上下文、`creator` 反过来不被覆盖，`creatorId` 等平铺
  形态同权）与写响应快照的时间戳格式（`Date` → `yyyy-MM-dd HH:mm:ss`，直接测导出的
  `snapshotOf`，因为 sql.js 永远只给文本）。
  契约**不手写**：`tests/support/lowcode.ts` 从 Flyway 迁移里读出 `MODEL:systemDept` 的真 JSON。
- `tests/menu-write.test.ts` 跑真 sql.js + 真契约（`support/lowcode.ts` 从 Flyway 迁移里
  读 `MODEL:systemMenu`），34 条：四个必填按契约属性序报、`parent` 链的 `data` 与写库范围
  （含「两层 id-only 是 2」「非末端层只给 id 也整行写」）、`children` 三种 500 的次序与
  「空集合不是跳过」、`MenuOverrides.record` 的触发时机、请求体通道七组。
- `tests/menu-tree-write.test.ts` 跑真 sql.js + 纯逻辑，23 条：`dropType` 先于一切、
  `source` 先于 `target`、`move inner` 到 `0` 不是归根、`NULL` 与 `0` 不同层、
  重排把整层压成 `1..n` 且顺序没变也照写、两条树端点的 metadata 落点。
- `backend-ts/tests/contracts/menu.test.ts` 与 `dept.test.ts` 同一套分层：十二条写端点
  全注册（空体走 400 旧信封而不是 404）、方法与鉴权次序、目录同步的物化与幂等。
- `backend-ts/tests/contracts/dept.test.ts` 走真 sql.js + 完整 HTTP 装配，证明的是
  协议层：六个别名逐字节相同、`page` 四分支、`POST lbc` 的四种请求体边界、参数文案、
  租户与准入，以及写侧五端点已注册（不再 404）+ 方法不对仍 405 + 匿名 401 先于读体 +
  `receiveText()` 不看 `Content-Type` + 契约快照缺失是 500。
  与功能包那一份**不重复**——那边看不到信封与鉴权顺序。
- `backend-ts/tests/contracts/role.test.ts` 同一套分层，31 条用例。它专门钉住三件功能包
  层看不见的事：GET 版 `list-by-condition` 与 POST 版同路径不同方法（行序相反）、
  `page` 与 `/list` 对同一参数名的相反语义、以及**匿名请求一律 401**（含未迁移的写侧
  与未知子路径）。
- 真 PostgreSQL 的端到端（三个 REST 端点 + 幂等 + 覆盖捕获 + 空声明停用 +
  测后清理回 `system_menu` 951 行 / `system_menu_metadata` 0 行）只在
  `docs/features/ts-backend-migration/migration-ledger.md` 的记录里有证据；探针是
  `/w/probe/e2e-menu-pg.ts` + 容器内 `/tmp/run-menu-pg.sh`。**sql.js 单测不能证明 PG 能执行**。

## 未迁移的部分（不要假装测过）

- `MenuOverrides`（Kotlin `CrudMutationSpi`）：把后台表单提交转成人工覆盖的钩子，挂在 CRUD
  事务的 `afterUpdate` / `afterUpsert` 上。TS 侧没有 CRUD 生命周期 SPI，尚未迁移；
  `tests/service.test.ts` 头部注释同样写明。同步侧的「不吃掉已有覆盖」已实现并有用例。
- 菜单的写侧端点（`change-parent` / `move` / CRUD）与 `MenuOverrides`，打过来仍是 404。
- 部门通用 CRUD（`create` / `upsert` / `update` / `delete` / `delete-list`）未迁移。
- 角色 Excel 端点（`export-excel` / `get-import-template` / `import`）未迁移。
- **`tree` / `breadcrumb` 不吃条件参数**（`?name=x` 无效果，182 实测）：它们走的是
  `findAllBlocking()`，与 `queryFields` 无关。别因为「看起来该筛」而补上。
- **菜单显隐只有 `visible` 一个字段。** `system_menu.status` 已由迁移 `20261124.120000`
  删除；`visible = true` 是侧栏菜单，`false` 是详情页（可路由、可授权，不进侧栏）。
  `simple-list`（角色授权数据源）**不按 `visible` 过滤**，侧栏那侧的滤枝在前端
  `buildNavigation()` 与 `system-auth` 的 `hasVisibleAncestors()`。任何「再补一个启用位」
  的改动都会复活 2083
  地区管理那种「管理员改一个字段、侧栏读另一个字段」的断链。
