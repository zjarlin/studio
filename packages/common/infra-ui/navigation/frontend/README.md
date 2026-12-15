# 菜单导航

侧栏展开时，有菜单编辑权限的用户可直接拖动菜单到同级条目的上半区或下半区；
蓝色插入线表示落点。将首页拖到首条菜单上方即可置顶，松手保存到后端，刷新后保持顺序。
实现复用 `NavigationMenu`，排序能力由 `system-user` 的布局插件注册到 `@zjarlin/layout` 扩展点；没有该插件时导航保持只读。
浏览器验收 `bun run test:menu-admin:browser` 覆盖真实拖放、刷新持久化、无效放置和保存失败。

业务入口来自依赖包 `/pages` 与页面 `v-meta:id` 锚点。后端生效菜单决定名称、图标、路径、层级、显隐及缓存；菜单行到路由的规则在 `menu-routes.mjs`，宿主只做「规格 → `RouteRecordRaw`」的适配，不从组件文件名猜路径。

运行期 CRUD 资源是一个受控例外：宿主在同一轮导航装配中读取 `/runtime-crud/resources`，把资源定义里的 `menu`
遍历成菜单记录，并将 `runtimeResource` 写入路由元信息；页面组件统一是 `@zjarlin/runtime-crud-ui` 的 `RuntimeResourcePage`（`resource/index`，隐藏页，只从菜单行的 `runtimeResource` 取资源编码）。

旧 `系统管理` 目录下可被普通 CRUD 替代的页面继续保留，用于与运行期资源逐项对照；导航装配只在内存副本的页面名称后追加
`（已弃用）`，不修改 `system_menu`、权限或旧路由。`视图管理` 仍保留原有树形菜单管理实现，不追加该标记；运行期资源在追加到菜单树后也不带该标记。

`catalog.mjs` 只负责生效菜单的侧栏、授权路径与缓存计算。演示菜单由 `defaults.mjs` 从同一构建契约派生，不维护静态菜单或旧目录升级器。人工覆盖在后端 CRUD 事务里持久化，恢复源码默认值才会清除覆盖。

技术路由名属于代码锚点，内部链接按名称跳转；首页锚点 `ApplicationHome` 决定 Logo、面包屑和固定页签的目标。页面缓存键包含路由身份，直接刷新动态地址时不会复用装配前的 404 缓存。

2026-11-06：提交 `66cdc0f` 的 TeamCity 8327/8328 后端及前端构建、测试、开发部署通过；隔离 API 的真实构建产物浏览器验证覆盖 7 页、5 个自定义地址、内部链接、直接刷新和菜单重置。该证据不代表真实业务数据或桌面验收。
2026-11-06（菜单空白的三个独立成因）：`createI18n({ flatJson: true })` 会原地改写传入的 `messages`，装配时改传 `copyMessages()`；权限接口 `AuthMenu` 现在返回 `type/status/sort`，缺失时前端按「有 component 即页面」判定；迁移 `V20261106_190000` 把 4008 改写到 `iot/assets/index` 并停用重复行，`examples` 目录不再被采集器按名字整目录跳过。

## 菜单行 → 路由规格（`menu-routes.mjs`）

`planMenuRoutes(menus, options)` 是纯函数：入参是后端菜单行与四个查询口
（`reservedPaths` / `declarations` / `componentByPath` / `describePage`），出参是
`{ routes, home, warnings, blockedPaths }`。它**不 import Vue**，产出的 `routes[]` 是
`{ path, name, pageComponent, mode, meta }` 规格而不是 `RouteRecordRaw` —— 因此能在
`node --test` 里直接断言（`tests/menu-routes.test.mjs`）。

放进本目录而不是 `@zjarlin/layout` 的理由是依赖方向：`layout` 依赖 `@ui-kit/*`，规则回头
import `layout` 会成环；而它唯一的漂移判据 `menuComponentWarning()` 就在隔壁 `catalog.mjs`，
拆开就会变成「同一件事两处口径」。

宿主 `ui/src/host/routing/index.ts` 只剩三件事：把容器里的 `Page` 描述成 `describePage()` 要的形状、
按 `mode` 选 `ComponentPage.routeComponent` 或 `PageHost` + props、`addRoute` 并刷新
`availablePagePaths`。成环检测、非法路径、目录/按钮行跳过、壳地址占用、同址冲突双双不挂、
`visible:false` 仍生成路由（`meta.hidden`）、`runtimeResource` / `layout`（旧 `mobileScreen`）透传、
`keepAlive:false` → `noCache`，全都只在 `menu-routes.mjs` 一处改动。

一个容易写错的语义：`route.name` 只在**按路径兜底命中**时才用声明的 `componentName`
（即 `componentByPath.get(path) === component`），否则是 `menu:${row.id}`。这是历史行为，
测试钉住了它。

### 空 `component` 不是漂移

数据库里存在「有子级页面、自身没有组件」的目录型页面行（线上实例：`/infra/file`「文件管理」，
`component` 为空，子级 `/infra/file/file` → `infra/file/index`）。`planMenuRoutes()` 在这种行上
按路径从构建产物兜底挂载，这是它该走的**正常**路径：
`collectCatalogDrift()` 也不把空组件算漂移，否则每次登录都会重发一次全量同步且永不收敛。

告警只在「数据库写了组件名、本次构建里却没有那个文件」时发 —— 那是旧客户端同步过的过期值，
兜底发生了、也应当留下痕迹。两处判定口径必须一致，否则同一行会一边「不算漂移」一边每轮刷告警。

## 装完菜单路由后的重解析判据（`route-refresh.mjs`）

`refreshNavigation()` 装完菜单路由后必须让 vue-router 重新解析当前地址，否则深层地址
会永远挂在首帧命中的兜底记录上。但**重新解析不是无条件的**：同址 `replace()` 在
vue-router 里是一次「覆盖 `pendingLocation` 再判 duplicated」的空导航，它会把同一刻
正在进行的那次导航判成 `cancelled`。

2026-11-28 实测（本地 dev 与生产产物都复现，5 组共 9 次全部命中）的失败链：

1. 登录表单 `await login()` 成功后 `router.replace(safeRedirect(...))` 发起回跳；
2. 同一刻 `sessionRevision` 变化唤醒 `refreshNavigation()`，`loadProfile()` 命中缓存立刻返回，
   装完路由后执行 `replace(current.fullPath)` —— 而 `current` 仍是 `/login`（回跳还没落地）；
3. 回跳被判 `cancelled`（`type=8`），`replace('/login')` 自己又判 `duplicated`（`type=16`）；
4. 结果：**登录接口 200、会话已写入，页面停在登录页不动**，控制台没有任何错误
   —— 现场看起来像「密码错」，实际刷新一下就能进。

判据因此是**路由记录同一性**（`needsRouteRefresh(current, router.resolve(current.fullPath))`）：
把当前地址重新解析一遍，命中的路由记录逐条 `===` 与已生效的完全相同就跳过这次 replace。
不用 `matched.length` 或 `name` 代替 —— 菜单重装（`removeRoute()` + `addRoute()`）后路径不变
但记录对象是新的，只比长度 / 名字会把「重装」误判成「没变」，页面于是留着旧的 `meta.titleKey`
与 `keepAlive`。

回归用例：`tests/route-refresh.test.mjs`（用真实 `vue-router` 跑，含一条
「空导航确实会取消进行中的导航」的反证）。

## 侧栏右键菜单管理（共享件）

管理员直接把鼠标放在侧栏菜单上右键，就能「编辑菜单 / 新建同级菜单 / 新建子菜单」，
不必先绕到「系统管理 → 视图管理」找那一行；编辑走的是视图管理同一张表单，名称、图标、
路由、排序、上级一次改完，不存在第二份菜单编辑器。

- 三层分工：通用弹层（定位 / 关闭 / 命令键回传，不认识菜单）在
  `@ui-kit/components/context-menu`；菜单权限、命令键与身份回读在
  `@zjarlin/system-user-ui` 的 `frontend/components/sidebar-menu-host/`；表单装配与排序工厂同在该目录。
  `@zjarlin/layout` 只保留两个扩展点接口；
- `SidebarMenuRef` 的字段定义只有一份：本目录 `catalog.d.mts` 的 `MenuNodeData`，
  业务侧的 `SidebarMenuRef` 是它的别名（换成两个同名接口时，字段各改一半会在运行期对不上）；
- `catalog.mjs` 的 `menuData(row)` 给每个导航节点带上 `data.menuId/menuType/menuParentId`，
  只透传、不解释；静态壳路由没有身份，因此右键不出现管理动作；
- 系统宿主通过 `@zjarlin/system-user-ui` 的 `./layout-plugin` 自动注册 `SidebarMenuAdminLayer.vue` 与排序工厂；
  `AdminLayout` 只读取布局注册表，没有系统包时导航保持只读；
- 验收：`ui/scripts/menu-admin.e2e.mjs`（接口夹具，覆盖三个入口、改名后侧栏即时刷新、
  上级候选不含自己、新建子菜单回填上级）。
