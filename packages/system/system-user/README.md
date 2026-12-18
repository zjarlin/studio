# 用户与权限页面包

`@zjarlin/system-user-ui` 提供系统管理域的用户、部门、角色、菜单页面，以及个人中心组件，并附带一个可跨宿主复用的侧栏菜单快捷管理件；此外承载**后端半边的菜单目录同步**（`MenuCatalogService`）。页面不自己发请求之外的任何宿主假设：接口契约在本包 `shared/`，通用组件来自 `@zjarlin/ui-kit`，菜单规则来自 `@zjarlin/navigation`。

维护、扩展与宿主接入规则（含后端同步的取舍与未迁移项）见 [AGENTS.md](AGENTS.md)。

浏览器宿主依赖本包后，通过 `./di` 自动获得用户偏好存储。它实现配置中心的
`SettingsPersistencePort`，从当前容器注入 `HOST_AUTH` 和 `HOST_REQUEST_CLIENT`；
认证身份只用于缓存分区和发送前校验，接口不接收客户端指定的用户 ID。
只使用服务端 `./backend` 的宿主不会加载浏览器实现。

## 页面注册

[pages.ts](pages.ts) 只做一件事：

```ts
export const pages = import.meta.glob('./frontend/views/system/**/index.vue')
```

glob 只覆盖 `frontend/views/system/<模块>/index.vue`，因此 **`frontend/views/Profile/` 下的组件不会进入页面表**（注释里写明：个人中心由宿主通过 props 装配，不注册旧宿主专用 Profile 页面）。应用壳拿到 `pages` 后自行拼路由，并叠加后端菜单。

## 页面清单

| 页面 | 组件 | 路由 | `v-meta` 组件名 |
| --- | --- | --- | --- |
| 部门管理 | [dept/index.vue](frontend/views/system/dept/index.vue) | `/system/dept` | `SystemDept` |
| 角色管理 | [role/index.vue](frontend/views/system/role/index.vue) | `/system/role` | `SystemRole` |
| 视图管理 | [menu/index.vue](frontend/views/system/menu/index.vue) | `/system/menu` | `SystemMenu` |
| 用户管理 | [user/index.vue](frontend/views/system/user/index.vue) | `/system/user` | `SystemUser` |

- 菜单页的 `index.vue` 只声明 `v-meta` 并装配 [MenuManagement.vue](frontend/views/system/menu/MenuManagement.vue)，交互主体在同目录那个文件里；细节见 [menu/README.md](frontend/views/system/menu/README.md)。
- 用户页左栏是部门树（[DeptTree.vue](frontend/views/system/user/DeptTree.vue)），点击节点把 `deptId` 塞进查询条件。
- 部门页已换成 `MetaTable`（`runtime_resource: system_dept`）+ 树模式：搜索/表格/新增/编辑/分页来自登记，页面只补负责人下拉、上级部门树与批量删除。
- 角色页的主表已换成 `MetaTable`（`runtime_resource: system_role`）：搜索、表格、新增/编辑、分页与基础权限位来自登记，写动作经 `option.writePath` 落到业务端点；页面只保留导出、批量删除与两个分配弹窗。`RoleForm.vue` 已删除。
- 其余表单是独立 SFC：`RoleAssignMenuForm` / `RoleDataPermissionForm` / `MenuForm` / `ResetMenuDefaults` / `UserForm` / `UserImportForm` / `UserAssignRoleForm`。

## 个人中心

`frontend/views/Profile/` 是**给宿主装配的两份实现**，都要求宿主注入能力，不绑定认证 Store：

- [Index.vue](frontend/views/Profile/Index.vue)：`ProfileUser`（摘要卡）+ `BasicInfo`（基本资料）+ `ResetPwd`（改密码）的整页布局，通过 `UserProfileService` 获取资料与改密接口。文件头有 `TODO 收敛个人资料页布局与表单状态`，其中 `UserSocial` 标签页已注释掉。
- [PersonalCenter.vue](frontend/views/Profile/PersonalCenter.vue)：无 store 依赖的纯受控编辑器，props 为 `profile`、`demo`、`t`、`readAvatar(file)`、`saveProfile(changes)`、`changePassword(old, new)`；演示模式不渲染密码框。固定路由页由 `@zjarlin/system-user-profile-ui` 装配，组件约束见 [Profile/README.md](frontend/views/Profile/README.md)。

## 后端接口

按资源服务从本包 `shared/` 引入，无自带 HTTP 客户端：

| 子路径 | 使用方 |
| --- | --- |
| `system/user` | 用户列表与增删改、状态开关、导出、重置密码；部门页的负责人下拉 |
| `system/dept` | 部门树、部门页 CRUD、角色数据权限的部门选择 |
| `system/role` | 角色页 CRUD、导出、分配菜单、数据权限 |
| `system/menu` | 菜单树 CRUD、状态开关、`moveMenu` 同级排序 |
| `system/permission` | 角色分配菜单、用户分配角色 |
| `system/post` | 用户表单里的岗位选择 |
| `system/user/profile` | 个人资料读取与更新、改密码 |
| `system/user/socialUser` | 社交账号绑定（当前入口已注释） |

## 后端半边（`backend/`）：菜单目录同步、菜单读侧与部门读侧

动态视图来源可通过 `@zjarlin/system-user-ui/view-catalog` 的 `createViewCatalogWriter(api)` 取得 `sync(catalog)`；它先执行宿主目录校验，再调用既有 `MenuCatalogApi.synchronize()`。宿主可把它注册为 Cordis 的 `host:view-catalog`，无需开放数据库或另写一套菜单同步。

包名里的 `-ui` 是历史名，**现在这个包也承载后端半边**（与 `system-area` 同一个做法：包名保持不变，
免得与 `ui/package.json` 的依赖、后端菜单的 `component`、`pages.ts` 的既有接线脱钩）。

对应 Kotlin `studio/lib/system/user` 的 `menu/` 五个文件（`MenuCatalog.kt` / `MenuCatalogService.kt`
342 行 / `MenuMetadata.kt` / `MenuOverrides.kt` / `MenuValues.kt`）。职责是：把前端构建产物
`virtual:page-catalog` 生成的菜单声明**物化**成 `system_menu` 行，并把「源码默认值 / 人工覆盖 /
上次生效值」三类状态持久化到 `system_menu_metadata`——**不是**菜单 CRUD 页面。

| 端点 | 入参 | 语义 |
| --- | --- | --- |
| `POST /system/menu/metadata/sync` | `MenuCatalog` JSON 体 | 物化声明，返回本次声明的条目数（含按钮）；仅平台管理员 |
| `GET /system/menu/metadata/exists?id=` | `id` 十进制字符串 | 该菜单是否由目录接管（有元数据行） |
| `PUT /system/menu/metadata/reset?id=` | `id` 十进制字符串 | 清空人工覆盖回到源码默认值；无元数据行时 `false` |

三条端点都在 `POST/PUT/GET /system/menu/metadata/**`，没有第二套协议入口。

### 读侧（`/system/menu`、`/system/dept` 与 `/system/role`）

三个 `routeKey` 各自一个模块，**不要合并**（合了之后任一侧的 `NOT_HANDLED` 都会落到
另一侧的兜底上）。

| 端点（前缀省略） | 语义 |
| --- | --- |
| `GET /system/menu/{list,simple-list,list-all-simple,tree,breadcrumb}` | 菜单读侧，对齐 `MenuServiceImpl` 五个读方法 + `MenuHierarchy.kt` |
| `GET /system/dept/{simple-list,list,list-all,list-simple,list-all-simple,list-by-condition}` | 六个别名，同一个 `simpleList(conditions)` |
| `GET /system/dept/page` | 分页；`pageSize ∈ {-1,0,2147483647}` 是「不限」 |
| `GET /system/dept/get?id=` | 单行；不存在回 `data:null`（不是 404） |
| `GET /system/dept/tree?keyword=` | 树；`keyword` 是**剪枝**不是过滤 |
| `GET /system/dept/breadcrumb?nodeId=` | 根 → 叶，`children` 清空，另有 `breadcrumbText` |
| `POST /system/dept/list-by-condition` | 实体当条件；空体 / `null` / 空白体都是「不带条件」 |
| `GET /system/role/{simple-list,list,list-all,list-simple,list-all-simple,list-by-condition}` | 六个别名，同一个 `simpleList(conditions)`；**含 GET 版 `list-by-condition`** |
| `GET /system/role/page` | 只认 `name`/`code`(ilike)/`status`/`createTime`，排序 `sort ASC, id ASC` |
| `GET /system/role/get?id=` | 单行；不存在回 `data:null`（不是 404） |
| `POST /system/role/list-by-condition` | 实体当条件；`ORDER BY id DESC`，与 GET 版行序相反 |

角色读侧有三处与部门**相反**、`不要顺手统一`：`page` 的排序（`sort ASC, id ASC` 对
`id DESC`）、`code` 的运算符（`page` 上 `ilike`、别名的 `queryFields` 上是 `EQ`）、
以及 `page` 只认四个条件（`dataScope`/`remark`/`sort`/`type` 在 `page` 上被忽略）。

**写侧范围**：部门已接入 `change-parent` / `move`，以及通用 CRUD 五端点
（`create` / `upsert` / `update` / `delete` / `delete-list`，落 [dept-write.ts](backend/dept-write.ts)
的 `DeptWriteService`，字段校验读 `lowcode_runtime_contract` 的 `MODEL:systemDept`）；
角色的 `create` / `upsert` / `update` / `delete` / `delete-list` 也已接入；
菜单的十二条写端点同样落 TS（[menu-write.ts](backend/menu-write.ts) 的 `MenuWriteService`
五条 + [menu-tree-write.ts](backend/menu-tree-write.ts) 的 `MenuTreeWriteService` 两条，
外加 `children` / `childrenIds` 两条平铺通道，读 `MODEL:systemMenu`）。
只剩角色 Excel 端点未迁移（JVM 上那三端点存在且开权限，是唯一有 Excel 的模块）。

菜单写侧与其余三个模块都不同，三处**不要顺手统一**：

- **`parent` 链的判据是「这一层有没有内容」**：`dirty = scalars.size > 0 || parent 已提交
  || children 已提交`。只给 `{id}` 的层目标行一个字节都不碰、响应里是**裸 id 字符串**；
  提交了自己的 `parent` 的非末端层**整行写一次**（含它自己的 `parent_id`）。所以
  「`{id,parent:{id:1083,parent:{id:2}}}`」的 `data` 是 **2** 不是 1。
- **`children` 是完整替换集**，而且 `children: []` 在目标自己有子时同样是 500
  （不是「空集合跳过」）。三种 500 的次序是 不存在 → 转移 → 漏列，且全读**写前**快照 ——
  所以是 `assertChildren` / `writeChildren` 两段，不是一份递归。
- **`0` 在三处的方向各不相同**：`update` 的 `parentId: 0` 真落 `0`；`change-parent` 的
  `parentId: 0` 是归根（写 NULL）；`move inner` 到 `0` 是 `400 树节点不存在: 0`。

`MenuOverrides.record` 只对**根实体**调一次：`change-parent` / `move inner` 写 `parent`，
重排给整层每一行各写一次 `sort`，`parent` 目标行与 `children` 子行的 metadata 不变。
两条树端点都不碰 `updater` / `creator` / `create_time`（与通用 CRUD 写侧相反）。

部门 CRUD 写侧已过 182 上的 **JVM ⇄ TS 对拍**（67 条：54 一致、13 条分叉全部落在
已记账的 500/400 文案与 `system_area` 缺审计列三条偏离上）。对拍在真 PostgreSQL 上抓出
三处 sql.js 测不到的缺陷并已修：写响应时间戳被 `String(Date)`、`update`/`upsert` 漏了
`tenant_id`/`updater`/`creator` 三列覆盖、`updaterId`/`creatorId` 平铺 id 视图未解析。

旧协议适配器统一执行**路由匹配 → 鉴权 → 参数解析**。这对应 Ktor 的
`RestPermissionAuthorization`（挂在 `AuthenticationChecked`，即**路由树选中叶子之后**）：
`GET /system/role/no-such` 匿名是 404，`GET /system/role/list?status=abc` 匿名是 401。

对外入口共享同一份 `MenuCatalogService`，读侧各自一份 service：

```ts
import {
  DatabaseMenuCatalogLock,
  DeptReadService, DeptTreeWriteService, DeptWriteService,
  MenuCatalogService, MenuReadService, MenuTreeWriteService, MenuWriteService,
  RoleReadService, RoleWriteService,
  deptRouteApp, menuRouteApp, roleRouteApp,
} from '@zjarlin/system-user-ui/backend'

const catalog = new MenuCatalogService(db, new DatabaseMenuCatalogLock(db))   // db 只需满足 MenuCatalogLockDbPort（一位 tryLock）
const menus = new MenuReadService(db)
const dept = new DeptReadService(db)
const roles = new RoleReadService(db)
const modules = [
  // 第三个 / 第四个参数分别是通用 CRUD 写侧与树写侧，都可选：不传时那些路由
  // **仍然存在**（`app.routes` 反查得到），只是调用即抛 —— 比「路由悄悄消失」好，
  // 后者会让匿名探测靠 404/401 的差别把端点表读出来。
  //
  // 实例必须与 `Application` 同生命周期：`LowcodeContractResolver` 自带
  // `lowcode_runtime_contract` 的进程级缓存，每次请求 new 一个会让每条
  // `create` 多一次契约查询。
  menuRouteApp(menus, catalog, new MenuWriteService(db, menus), new MenuTreeWriteService(db, menus)),
  deptRouteApp(dept, new DeptTreeWriteService(db, dept), new DeptWriteService(db, dept)),
  roleRouteApp(roles, new RoleWriteService(db, roles)),
]
```

三个读侧 service **各自一份**、不合并：它们的条件表、行序与形状都不同（部门 `page` 是
`id DESC` + 八个 `queryFields`；角色 `page` 是 `sort ASC, id ASC` + 只认四个条件，
`code` 还是 `ilike`；菜单只有两个条件、三份固定 fetcher）。合成一个服务会让这边的
fetcher 判据污染那边，而症状是「某个字段多了一个键」，只有对拍才发现。

`MenuCatalogService` 的三件事，任何一件都不能按「简单」重写：

- **认领**：首次同步按 `component`（页面）/ URL + 根级（目录）/ 页内身份 → 文案 + 权限码 + 同一父级
  （按钮）认领**已有的**菜单行，保留原 `menu_id`，于是角色授权 `role_menu_mapping` 不用重建。
  换包（metaId 前缀变了）时接管原元数据行，否则会按新 identity 再插一行撞 `menu_id` 唯一键。
- **人工覆盖捕获**：只有「当前库值 ≠ 上次生效值」的字段才算人工改过。判据错了会让每次源码升级
  都吞掉用户的显隐设置，或者永远改不回来。
- **保活**：声明里消失的菜单只停用（`status=0, visible=false`），不删；目录若还有未声明的旧孩子
  就继续保活，否则侧栏会留下点不开的空壳。重装时覆盖仍在，`reset` 才清空。

### 与 Kotlin 的差异

1. **互斥的语义与 Kotlin 一致，实现落在 `tgm-ext`**。Kotlin `DatabaseLock` 在 PostgreSQL 上走
   会话级 advisory lock（跨进程），单文件 SQLite 走进程内表。TS 侧同一套语义由
   `Db.tryLock(key, block)` 提供（`tgm-ext/backend/contract.ts`）：PostgreSQL 取专属会话 +
   `pg_try_advisory_lock`，sql.js 按库句柄持一份键集合。`DatabaseMenuCatalogLock` 只是把
   这位能力转发给 `Db` —— 「用哪种锁」跟着「连的是哪种方言」走，服务里**不分支方言**。
   仍然保留 `MENU_CATALOG_LOCK` token 的唯一理由是：用例需要绑一把「永远占用」的假锁来验证
   400 分支，而在真库上制造一次并发同步既慢又不稳。真锁以 `@Single(MENU_CATALOG_LOCK)` +
   `@inject(GRM_DB)` 自己登记，宿主不再 `new DatabaseMenuCatalogLock(...)`。
2. **`MenuOverrides`（`CrudMutationSpi`）未迁移**。Kotlin 把后台表单提交转成人工覆盖是靠
   `afterUpdate` / `afterUpsert` 钩子，挂在 CRUD 事务里。TS 侧没有 CRUD 生命周期 SPI，
   所以「管理员在视图管理页改一行 → 记成覆盖」这一段仍由 JVM 侧或人工编辑承担；
   同步侧的「不吃掉已有覆盖」已实现并有用例（`tests/service.test.ts` 头部注释同样写明）。
3. **`id` 上限是 `Number.MAX_SAFE_INTEGER` 而不是 int32**。菜单主键是 BIGINT，真库里存在
   `9000000000021`，按 int32 判会把真实菜单报成「格式错误」。超过 2^53 仍报格式错误 ——
   这是已知协议边界（要让整条链路改 BigInt，会波及 `el-tree` 的 `node-key`）。
4. **`POST /system/dept/list-by-condition` 的形状错误文案是中文**。JVM 那边是 Jackson 的
   英文栈（`Cannot construct instance of …$Builder`），前端没有任何分支按它分类。TS 统一成
   `请求参数 <name> 格式错误` / `请求必须是 JSON 对象` / `JSON 格式非法` 三句。
5. **`pageSize <= -2` 的文案是 `分页范围非法`**，JVM 是 `offset is too big`（Jimmer 内部守卫的
   英文）。与 `system-foundation` / `system-runtime-crud` 的既有一致 —— 三个模块各回一种文案
   比偏离本身更难排查。

## 侧栏菜单快捷管理（`./layout-plugin`）

`@zjarlin/system-user-ui` 的 `layout-plugin` 不是页面，而是一个**可自动装配到任意宿主导航上的管理插件**：在侧栏菜单项上右键即可编辑/新建同级/新建子级，或直接拖拽同级排序，不用先跳去「视图管理」找那一行。宿主只需把包列入直接依赖，Vite 会发现 `./layout-plugin`；不再由 `App.vue` 手工传组件和排序工厂。

装配点只有两处（[frontend/components/sidebar-menu-admin-layer](frontend/components/sidebar-menu-admin-layer/README.md) 本身不含弹层实现）：

- `SidebarMenuAdminLayer.vue`：右键弹层 + 视图管理同一张 `MenuForm.vue`，对外只暴露 `open(item, event)`；`onSaved` 由 `AdminLayout` 注入 `reloadNavigation`。
- `useSidebarMenuSort(onSaved)`：拖拽排序工厂，只接受同级前后移动，走注入的 `menu.moveMenu`（`PUT /system/menu/move`）。

右键能力按三层拆开，各层只做自己的事：

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 弹层 | `@ui-kit/components/context-menu` | 定位夹边、遮罩 / Esc 关闭、命令键回传、方向键与焦点归还。不认识菜单 |
| 菜单域状态 | 本包 `frontend/components/sidebar-menu-admin-layer/useSidebarMenuAdmin.ts` | 权限（`system:menu:update` / `system:menu:create`）、命令键 `edit` / `create-sibling` / `create-child`、`menuId` 身份回读 |
| 装配 | 本包 `SidebarMenuAdminLayer.vue` + `useSidebarMenuSort.ts` | 接视图管理同一张 `MenuForm`、走注入的 `menu.moveMenu` |

类型同理：`SidebarContextMenuItem` 是 `@ui-kit/components/context-menu` 的 `ContextMenuItem` 别名，
`SidebarMenuRef` 是 `@zjarlin/navigation/catalog.mjs` 的 `MenuNodeData` 别名 —— 只换名字不复制字段，
否则两边各改一半时字段名会在运行期悄悄对不上。布局包只保留 `SidebarMenuAdminContribution` /
`SidebarMenuSortContribution` 两个扩展点抽象类。

设计边界：菜单身份由宿主塞进 `NavigationItem.data`（`menuId/menuType/menuParentId`），静态路由没有身份就没有右键菜单；表单一律复用视图管理的 `MenuForm.vue`；保存后怎么刷新由 `AdminLayout` 决定（重取菜单与权限身份 / 重拉导航树）。

## 依赖

前端半边：`vue@^3.5`、`element-plus@^2.9`、`@zjarlin/ui-kit`、`@zjarlin/navigation`，全部由宿主提供
（`peerDependencies`，且都标了 `peerDependenciesMeta.optional` —— 后端宿主装本包时不会把 vue 拖进
依赖图，实测 bun 1.4.2）。

后端半边：`zod`、`@zjarlin/tgm-ext`、`@zjarlin/platform-http`
写进 `dependencies`（它们是运行期必需，且都是 workspace 内的包）。**不要**为了「好看」把
`@zjarlin/ui-kit` 从 optional 里挪出来：`bun142 install` 会在 workspace 里找不到它并直接
`error: Workspace dependency "@zjarlin/ui-kit" not found`。

## 验证

前端纯逻辑单测（根节点 `parentId` 归一与路径校验）不依赖 Vue / Element Plus：

```bash
node --test 'packages/system/system-user/tests/**/*.test.mjs'
```

宿主 `ui/` 的 `bun run test` 与 `studio` 的 `test:system-user` 都会跑同一组用例；页面与表单纯逻辑优先抽成
`.mjs` + `.d.mts`（同 `system-auth/shared/session.mjs` 的写法），不要把可测逻辑埋在 SFC 里。

后端半边（本包没有自己的 `node_modules`，tsc 与 bun 都借宿主 workspace 的那一份；需要 Bun 的用例在 182 执行）：

```bash
cd /w/studio/packages/system/system-user && ./node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-user/tests
```

`tests/service.test.ts` 跑的是**真 sql.js 连接**（不是记录式假库），逐条对照 Kotlin
`MenuCatalogPersistenceTest`；`tests/route.test.ts` 覆盖鉴权顺序、错误文案与载荷形状；宿主 `backend-ts/tests/contracts/{menu,dept}.test.ts` 从 REST 一路打到真 SQLite 库。

部门读侧三份用例分工：`tests/dept-read.test.ts`（真 sql.js，库里的行怎么变视图）、
`tests/dept-hierarchy.test.ts`（纯逻辑，分组/剪枝/成环，构造真库里不存在的脏数据）、
`backend-ts/tests/contracts/dept.test.ts`（协议层，六别名逐字节相同 + `page` 四分支 +
`POST lbc` 边界 + 租户准入 + 写侧 404）。三份**互不重复**，各自覆盖对方看不到的那一段。

角色读侧同一套分层，两份用例：`tests/role-read.test.ts`（真 sql.js，4 行角色 + 3 行菜单 +
授权的形状与 `menus` 的物理堆顺序）、`backend-ts/tests/contracts/role.test.ts`（协议层
31 条，含 `page` 与 `/list` 的语义不对称、GET 版 `list-by-condition`、
匿名命中路由一律 401 而未知路径 404）。

菜单写侧同样三份：`tests/menu-write.test.ts`（真 sql.js + 从 Flyway 迁移里读出的真契约，
证明必填次序、`parent` 链的 `data` 与写库范围、`children` 三种 500 的次序、
`MenuOverrides.record` 的触发时机）、`tests/menu-tree-write.test.ts`（真 sql.js + 纯逻辑，
证明 `dropType`/`source`/`target` 的判定次序、`0` 与 `NULL` 不同层、重排算法与写库范围）、
`backend-ts/tests/contracts/menu.test.ts`（协议层，十二条写端点全注册 + 空体走旧信封）。
这三份**都不写「记录 SQL 的假库」** —— 这一层真正会错的地方全在**次序**上，
假 session 会把错次序跑成绿。
真 PostgreSQL 的端到端结论与命令见
`docs/features/ts-backend-migration/migration-ledger.md` 的「2026-11-20 于 182 取得」小节。
