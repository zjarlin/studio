# 用户与权限包 Agent 指南

> 本文件是常驻上下文，与 `studio/AGENTS.md` 共用同一份 32768 字节预算（超出从尾部截断，
> 包级文件最先被挤掉）。判据留在这里，逐文件清单 / 实测台账 / 完整对照在 [`docs/`](docs/)。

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

本包未发布，以仓库路径 `packages/system/system-user` 和 workspace 依赖使用。前端半边导出
`@zjarlin/system-user-ui/shared` 中的 `UserService` / `DeptService` / `RoleService` / `MenuService` /
`UserProfileService` 与 `./di`；页面统一 `useService(XxxService)`。`@zjarlin/ui-kit` 与
`@zjarlin/navigation` 是 `peerDependencies` 且标了 `optional`
（**不要**挪进 `dependencies`）。后端半边的 `routeKey` 三者不同（`/system/menu` / `/system/dept` /
`/system/role`），**不要合并**：合了之后任一侧的 `NOT_HANDLED` 都会落到另一侧的兜底上。

逐文件清单（每个文件对齐的 Kotlin 来源、共用的入参/出参转换规则、锁端口）见
[`docs/entrypoints.md`](docs/entrypoints.md)。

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
- **角色模块的次序是「路由匹配 → 鉴权 → 参数解析」，三段缺一不可。** `handle()` 第一步判
  `path` 是否在 `ROLE_ROUTES`（17 条）里，不在就 `NOT_HANDLED` → 404；命中之后**一律**
  `requirePrincipal(context)`；然后才解析参数、读请求体。**未迁移的写侧也要列进
  `ROLE_ROUTES`**，否则「哪个端点还没迁」会靠 401/404 的差别泄露出去。⚠️「Ktor 的鉴权拦截器在
  routing 之前跑」是**错的**（182 实测：`GET /system/role/no-such` 匿名是 404，
  `GET /system/role/list?status=abc` 是 401）。完整对照见 [`docs/role-ordering.md`](docs/role-ordering.md)。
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
- **读侧形状不要「顺手统一」。** 同一个 `parent_id` 在部门六个别名 / `page` / `get` / `POST lbc`
  上是**内联对象**、在 `tree` / `breadcrumb` 上是**裸 id 字符串**；菜单 `list` 是纯标量、
  `tree` / `breadcrumb` 同时有 `children` 与 `childrenIds`、`simple-list` 只有四个键。三份形状
  各对应一条 Kotlin 序列化路径（`buildResponseFetcher` vs `withChildren` 重建），合了必丢字段。
- **`tree` / `breadcrumb` 的 `leafFlag` 是算出来的**（`children.isEmpty()`），不读库里那一列；
  用库列会让「加了下级但没人回写 `leaf_flag`」的部门永远展不开。
- **`parent` 的判据是「外键列有没有值」，不是「父级行在不在表里」**：`parent_id = 0` 回
  `"parent": "0"`（库里没有 id = 0 的行），`parent_id IS NULL` 才整个键缺失。
  而 `parentId` / `personInChargeId` 两个 id 视图**恒在**（值可为 `null`），别把 `<name>Id`
  也判成「null 即缺键」。
- **节点的键序要照抄**（`… visible, [parent,] children, parentId, childrenIds`，夹在标量之间）；
  `withChildrenIds` 是**重建**对象，不是展开追加。按字节对拍时 `JSON.stringify` 的保序就是契约。
- **编号列在 SQL 里就 `CAST(id AS TEXT)`，排序子句写表限定列名。** 前者避免 sql.js 把 int8
  交成 JS number（越过 2^53 永久丢精度）；后者避免 `ORDER BY id` 解析到 `CAST(...) AS id`
  这个**文本别名**、把数值序变成字典序。照抄 `system-foundation` 的读侧。
- **菜单编号对外一律十进制字符串**（主键 BIGINT 真有 `9000000000021`）。`id` 上限是
  `Number.MAX_SAFE_INTEGER`，不是 int32 —— `el-tree` 的 `node-key` 拿它做等值比较。
- **`visited` 不能写成 `while (x && visited.add(id))`。** `Set.add` 返回 Set 本身（恒真），
  那个循环条件等于没有防护：历史数据带环时会**死循环**，表现为接口挂住、前端一直转圈。
  必须先 `has` 再 `add`。这条是被真红过的用例抓出来的（当时整个包的测试卡到超时）。
- **角色读侧有两条互不相同的条件路径，同一个参数名在两个入口上的语义相反。**
  `RoleServiceImpl.findPage` 只认 `name` / `code`(ilike) / `status` / `createTime`，
  契约 `queryFields` 里的 `dataScope` / `remark` / `sort` / `type` 在 `page` 上**完全被忽略**；
  六个别名走 `buildParameterCondition`，七个条件全生效、`code` 是 **EQ**。
  182 实测 `/list?code=super` 回 `[]` 而 `/page?code=super` 回 `['1']` —— 补全任一侧都会错。
- **排序三处各不同**：角色 `page` 是 `sort ASC, id ASC`（与部门 `id DESC` 相反），
  `POST list-by-condition` 仍 `id DESC`，`simple-list` 一族**没有 `ORDER BY`**
  （行序不是契约）。`menus` 数组顺序同理是**物理堆顺序**：两条 `IN` 查询都**不加 `ORDER BY`**，
  期望值必须现取，写死数组在 PG / SQLite 上都不成立。
- **`dataScopeDeptIds` 的相等判定是集合相等**（`canonicalLongSet`：截断 → 去重 → 升序 → 逗号），
  不是 `jsonb =` 也不是互含；换序/重复/字符串元素都命中，多一个少一个都是 0 行。
- **`page` 的四个分支顺序就是契约**：`pageSize ∈ {-1, 0, 2147483647}` → `pageNo < 1` →
  `pageSize < -1` → offset 越界。`2147483647` 单独一支是 Jimmer 用 `Int.MAX_VALUE` 表示「不限」，
  `2147483646` 就是正常分页 —— 换顺序或差一都换结果。
- **`POST list-by-condition` 与参数条件走的是两条不同路径。** `buildCondition`（实体当条件）里
  字符串一律 `ilike '%v%'`、`parentId` / `personInChargeId` 被 `supportsEntityCondition()` 跳过
  （给了也不过滤）；`buildParameterCondition`（按 `queryFields`）里 `email` / `phone` 是 `EQ`、
  `parentId` 真过滤、报错名是 `id` 而不是参数名。写在一份实现里必然一半对不上。
- **互斥跟着方言走，不在服务里分支方言。** `DatabaseMenuCatalogLock` 只转发
  `Db.tryLock(key, block)`：PostgreSQL 上是会话级 advisory lock（跨进程），sql.js 上是按
  **库句柄**分的进程内键集合。想改锁的行为去 `tgm-ext` 的驱动，不要在本包加第二份实现，
  也不要在 `service.ts` 里写 `if (dialect === 'postgres')`。
  - 为什么必须绑专属会话：会话级 advisory lock 挂在**连接**上。在 `transaction()` 里另发一条
    `pg_try_advisory_lock` 会把锁留在归还池的那条连接上 —— 第一次成功、之后永久拿不到。
  - 为什么是「拿不到就 `null`」而不是排队：同步要整表读写，等待会把一次并发变成长事务排队；
    用户可见行为是 `菜单目录正在同步，请重试`（400），这是契约不是实现细节。
  - `MENU_CATALOG_LOCK` token 留着的唯一用途是用例绑一把「永远占用」的假锁验证 400 分支；
    **实现只有一个**（`DatabaseMenuCatalogLock`，`@Single(MENU_CATALOG_LOCK)` +
    `@inject(GRM_DB)` 自己登记，宿主不再 `new`）。
- **`component` / `componentName` 永远取源码**，人工覆盖在这两列上没有意义（改了也访问不到）。
- **声明里消失的菜单只停用，不删。** 有子菜单的重复行也不动——只删授权不删菜单会留下
  点不开的空壳，连带删子树等于替用户做了他没要求的破坏。
- `peerDependencies` 里的 `vue` / `element-plus` / `@zjarlin/ui-kit` 必须保持
  `peerDependenciesMeta.optional`：`bun install` 会在 workspace 里找不到 `ui-kit` 并报
  `error: Workspace dependency "@zjarlin/ui-kit" not found`。

上面前六条「读侧形状 / 条件 / 排序 / 编号」的逐行对照表（182 实测的每一条响应）见
[`docs/read-side-contracts.md`](docs/read-side-contracts.md)。

逐用例的验证台账见 [`docs/verification.md`](docs/verification.md)；未迁移的部分与「不要假装测过」的边界见
[`docs/unmigrated.md`](docs/unmigrated.md)。
