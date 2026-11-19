# 用户与权限包 Agent 指南

## 适用场景与职责边界

系统管理域的用户、部门、角色、菜单**页面**，个人中心组件，可跨宿主装配的侧栏菜单快捷管理件，
以及**后端半边的菜单目录同步与菜单读侧**（`MenuCatalogService` + `MenuReadService`）。
对应 Kotlin `studio/lib/system/user`（`SystemMenuController`、`MenuService`、
`MenuHierarchy.kt`、`menu/` 五个文件）。

**不含**：用户/部门/角色/菜单的 CRUD 服务端实现（那些走 `system-runtime-crud` 与
`@zjarlin/system-api` 的既有端点）、认证与会话、迁移与建表、HTTP 服务与响应信封。
菜单目录同步只处理「声明 → 菜单行」的物化与人工覆盖持久化，**不是**菜单编辑页的后端。
菜单**写侧**（`change-parent` / `move` / CRUD）仍未迁移：它依赖 Kotlin `MenuOverrides`
（`CrudMutationSpi`）的生命周期钩子，而 TS 侧还没有 CRUD 生命周期 SPI。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-user` 和 workspace 依赖使用。

前端半边：

- [pages.ts](pages.ts)：`import.meta.glob('./frontend/views/system/**/index.vue')`，只覆盖
  `system/<模块>/index.vue`；`frontend/views/Profile/` 不进入页面表（宿主用 props 装配）。
- [frontend/views/system/menu/README.md](frontend/views/system/menu/README.md)：视图管理页的
  「视图 ≠ 侧栏菜单」、根节点 `parentId` 两套标记与 `menu-parent.mjs` 的纯函数边界。
- [frontend/components/sidebar-menu-admin/README.md](frontend/components/sidebar-menu-admin/README.md)：
  侧栏右键与拖拽排序的装配端口。
- 接口一律来自 `@zjarlin/system-api` 的子路径，通用组件来自 `@zjarlin/ui-kit`；两者都是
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
  `validateMenuParentChange`、`enabledMenuIds`、`assertMenuStatus`。逐条对齐 Kotlin
  `MenuHierarchy.kt`，**不碰数据库**（输入已按 `sort ASC, id ASC` 排好）。
- [backend/menu-read.ts](backend/menu-read.ts)：`MenuReadService` —— `/system/menu` 读侧
  （`list` / `simple-list` / `list-all-simple` / `tree` / `breadcrumb`），对齐
  Kotlin `MenuServiceImpl` 的五个读方法 + `MenuHierarchy.kt`。
- [backend/route.ts](backend/route.ts)：`menuRouteModule(read, catalog)` —— 旧 `/admin-api/**`
  适配器的模块，装 `metadata/{sync,exists,reset}` 三个端点与读侧五个端点。
- [backend/trpc.ts](backend/trpc.ts)：`createMenuRouter` —— 新页面的主入口。
- [backend/access.ts](backend/access.ts) / [backend/parameters.ts](backend/parameters.ts)：
  两条入口共用的准入判定与入参解析（文案是契约，两处各写一遍必然漏改）。
- [backend/lock.ts](backend/lock.ts)：`MenuCatalogLock` 与 `InProcessMenuCatalogLock`。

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
- **REST 载荷要做运行时形状校验。** `as MenuCatalog` 在类型上成立、运行时不检查，
  `{"menus": {}}` 会一路走到 `.map()` 上炸成 TypeError → 500，而它本该是 400。
  形状错误统一 `请求体缺失、格式错误或 Content-Type 不受支持`（Kotlin 侧由 Ktor
  `ContentTransformationException` 翻成这句）。标量字段按 Jackson `ALLOW_COERCION_OF_SCALARS`
  收下（`{"name": 1}` → `"1"`），否则 JVM/TS 两侧在同一份载荷上会分叉。
- **tRPC 的声明形状不用 `.passthrough()`。** 多出来的键会被原样写进 `defaults` JSON，
  下次同步就当成「人工覆盖」，一份前端升级能让全站菜单显隐错乱。
- **未迁移端点回 `NOT_HANDLED`（→ 404），不要注册空实现。** 写侧现在仍是这样：
  `change-parent` / `move` / CRUD 回 404（`请求地址不存在`），而不是返回 `false` 或 `[]` ——
  前者让拖拽「安静地无效」，后者让侧栏安静地变空，两种都会把排查引向数据。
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
  `…, visible, [parent,] children, parentId, childrenIds, status_dictText` ——
  `children` / `parentId` / `childrenIds` 夹在标量与字典翻译之间。`JSON.stringify` 保序，
  按字节比的对拍会因此分叉。`withChildrenIds` 是**重建**对象，不是展开追加。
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
- **互斥目前是进程内锁**（`InProcessMenuCatalogLock`）。Kotlin 在 PostgreSQL 上走会话级
  advisory lock；TS 侧做不到是因为 `platform-db` 的驱动契约没有「连接专属锁」，而 advisory lock
  必须绑同一会话（在 `transaction()` 里另开语句会锁在池化连接上、事务结束不一定释放）。
  影响仅限多实例共用同一 PG：不会损坏数据（各自事务整行覆盖），但后提交者赢、
  `applied` 可能落后一轮。修法是在 `MenuCatalogDbConnection` 加 `tryAdvisoryLock(key)`
  由 postgres 驱动实现，**不要**在服务里分支方言。
- **`component` / `componentName` 永远取源码**，人工覆盖在这两列上没有意义（改了也访问不到）。
- **声明里消失的菜单只停用，不删。** 有子菜单的重复行也不动——只删授权不删菜单会留下
  点不开的空壳，连带删子树等于替用户做了他没要求的破坏。
- `peerDependencies` 里的 `vue` / `element-plus` / `@zjarlin/ui-kit` 必须保持
  `peerDependenciesMeta.optional`：`bun142 install` 会在 workspace 里找不到 `ui-kit` 并报
  `error: Workspace dependency "@zjarlin/ui-kit" not found`。

## 验证与证据边界

本机只做编辑与只读静态核对，构建、测试与数据库在 182 执行。本包没有自己的 `node_modules`，
`tsc` 与 `bun` 都借宿主 workspace 的那一份（**用 `./node_modules/.bin/tsc`，不要 `bun x tsc`**）：

```bash
cd /w/studio/packages/system/system-user && ./node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-user/tests
cd /w/backend-ts && bun142 test tests          # 含 tests/contracts/menu.test.ts
```

- `tests/service.test.ts` 跑**真 sql.js 连接**，逐条对照 Kotlin `MenuCatalogPersistenceTest` 六个场景
  （认领旧 ID 与授权、换包接管、重复行合并、有孩子的重复行不动、移除只停用、重装保留覆盖、reset）。
- `tests/catalog.test.ts` 对照 `MenuCatalogTest` 的校验顺序与逐字文案。
- `tests/route.test.ts` / `tests/trpc.test.ts` 覆盖鉴权顺序、`NOT_HANDLED`、载荷形状错误与
  `id` 解析；`menuIdOf` 的 2^53 边界有意义，别把它改成 int32。
- 真 PostgreSQL 的端到端（三个 REST 端点 + 三个 tRPC 过程 + 幂等 + 覆盖捕获 + 空声明停用 +
  测后清理回 `system_menu` 951 行 / `system_menu_metadata` 0 行）只在
  `docs/features/ts-backend-migration/migration-ledger.md` 的记录里有证据；探针是
  `/w/probe/e2e-menu-pg.ts` + 容器内 `/tmp/run-menu-pg.sh`。**sql.js 单测不能证明 PG 能执行**。

## 未迁移的部分（不要假装测过）

- `MenuOverrides`（Kotlin `CrudMutationSpi`）：把后台表单提交转成人工覆盖的钩子，挂在 CRUD
  事务的 `afterUpdate` / `afterUpsert` 上。TS 侧没有 CRUD 生命周期 SPI，尚未迁移；
  `tests/service.test.ts` 头部注释同样写明。同步侧的「不吃掉已有覆盖」已实现并有用例。
- 菜单的另一半端点（`tree` / `list` / `simple-list` / `list-all-simple` / `breadcrumb` /
  `change-parent` / `move`）与 `MenuHierarchy.kt` 的树/面包屑/环校验，打过来仍是 404。
