# 应用壳

壳按「一个文件只表达一件事」拆开，`AdminLayout.vue` 只做装配：

| 文件 | 职责 |
| --- | --- |
| `AdminLayout.vue` | 装配：导航数据、页签状态、缓存 key、`openSettings` 注入、KeepAlive、把四块拼起来 |
| `ShellSidebar.vue` | 侧栏：Logo + `NavigationMenu`，只渲染，跳转 / 排序 / 右键都可由上层 emit |
| `ShellHeader.vue` | 顶栏：折叠按钮 + 面包屑 + 租户 / 主题 / 全屏 / 设置 / 页面助手 / 头像（除租户下拉与头像，其余一律 38px 图标按钮，页面助手传 `ChatDotRound`） |
| `ShellFooter.vue` | 页脚：`footer · © 年份 站点名` |
| `useShellLayout.ts` | 折叠 / 移动端抽屉 / 全屏状态与三个监听器（组件不各自 addEventListener） |
| `TagsView.vue` | 页签条（独立的 DOM 结构与滚动逻辑，保持单独文件） |
| `SettingsDrawer.vue` | 设置抽屉（表单较长，保持单独文件） |
| `pageTabs.mjs` / `usePageTabs.ts` | 页签纯函数与状态（见下节） |
| `menuItems.ts` / `menuIcons.ts` | 导航树 → 菜单项映射、图标名 → 组件 |

状态与渲染的边界：`collapsed` / `isMobile` / `mobileMenuOpen` / `fullscreen` 只在 `useShellLayout` 里；
`ShellHeader` / `ShellSidebar` 不持有任何布局状态，只收 props + emit，所以移动端与桌面端可以给同一个按钮不同语义。

样式归属：令牌与页面骨架在 `../ui-kit/frontend/styles/`（`tokens` / `base` / `element` / `shell` / `page`），聚合入口是
`../ui-kit/frontend/styles/theme.css`（16 行，只做 `@import`，顺序不可调）。`shell.css` 里的类名只允许壳组件产出，
业务页面用 `page.css` 的公共类或自己的 `<style scoped>`。

`Logo.vue` 从应用设置读取名称与图标；`LogoPicker.vue` 支持选择本机 SVG / PNG / JPEG / WebP / ICO 并预览、
恢复默认（图标校验与解码的唯一实现在 `@ui-kit/utils/logoFile`，1 MB 上限）。`AppIcon.vue` 是左上图标与
设置预览共用的默认图标回退；`settingsSaveState` 把存储失败展示为「当前页面临时生效」。

页面用 `inject<() => void>('openSettings')` 打开设置。导航元数据由宿主路由随页面文件装配，
本包不拥有业务菜单，也不依赖后端账号。

布局沿用「单列可折叠暗侧栏 + 顶栏 + 页签」，**不是** `ui-convention` 里的「导航导轨 + 树」两栏形态：
本仓一级菜单数量少、层级不超过 3 级，折叠后靠悬浮子菜单即可覆盖；换形态会同时改动宿主与模板，
且与既有站点的视觉基线不一致。这是有意的偏离，不是遗漏。

## 自动装配

布局不使用独立的 Cordis 根，注册表挂在宿主同一棵 `Context` 上，由三个宿主插件按序装配：

| 插件（定义在宿主 `ui/src/cordis-plugins/definitions/`） | 作用 |
| --- | --- |
| `layout/runtime` | 装载 `LayoutRegistry` 服务，提供 `ctx.layout` |
| `layout/contribution-N` | 把 `virtual:layout-plugins` 的每项注册成市场条目并装载，注册动作落在各自 Fiber 上 |
| `layout/vue-host` | 把 `ctx.get('layout')` 通过 `app.provide(LAYOUT_REGISTRY_KEY)` 交给 Vue |

功能包导出 `./layout-plugin`，在插件里使用 `registerLayout(ctx, SLOT, contribution)`。注册动作归 Cordis Fiber 管理，插件卸载后扩展自动回收；`AdminLayout` 不接收业务组件 props。

宿主不得另起 `new Context()` 装载布局插件：那样会得到第二个注册表，`inject` 拿到哪一个取决于时序。

## 多页签与页面缓存

页签身份是 `route.path`（`pageTabs.mjs` 的 `tabKeyOf`），不是 `route.fullPath`：同一个页面里的 query 变化（组态工作台的 `tool` / `view` / `dash`）只更新该页签的落点，不新开页签。`upsertTab / withPinnedHome / applyTabCommand / closeTab` 都是纯函数，`pageTabs.test.mjs` 覆盖。

`KeepAlive` 的缓存 key 同样按页面身份算（`cacheKeyOf`），**不能**用 `fullPath`：组态工作台每切一次工具就换一个 `fullPath`，会在 `KeepAlive` 里堆出多个同名实例，每个实例各持一份 `tool` / 选中画面，路由一变它们全部 `onActivated`，各自把「自己那份」写回 URL，形成乒乓（点一下「大屏」会连着在 `drawing → dashboards → workshop` 之间跳）。

页面若确实以 query 区分「另一条记录」（典型是同类目下的不同详情，例如 `?id=`），在组件里声明即可：

```ts
defineOptions({ name: 'InfraJobLog', cacheQueryKeys: ['id'] })
```

也可以在路由 `meta.cacheQuery` 里声明（优先级更高）。默认不声明 = query 完全不参与缓存身份。路由名同样参与 key，且 `not-found` / `login` 不入缓存 —— 菜单路由是异步装配的，首帧可能先命中兜底路由，与真实页面同 path。

## 顶栏租户切换器

数据隔离只有租户一个维度（业务「项目」`iot_project` 已退役）。`system-tenant` 通过 `./layout-plugin` 自动注册顶栏租户组件，`AdminLayout` 只读取布局注册表，不接收业务组件参数。宿主不存第二份当前租户状态 —— 真相源是会话里的 `visitTenantId`（没写过时等于会话租户 `tenantId`）。

- 只在壳内页面渲染（`route.meta.public` 为假）；组件自己再按 `GET:/system/tenant/**` 或超管收敛，没权限时整个下拉不出现。
- 切换只调 `setVisitTenantId(id)` 写会话：它递增 `sessionRevision`，组态画布的 `identityRevision` 随之重连，`KeepAlive` 里的旧实例也一并退场。
- `pageCacheKey` 里带上了 `getVisitTenantId()`：切租户后页面按新租户重新取数。只加 `watch` 不够——列表、选中项、草稿都是实例级状态，复用实例必串。
- URL 不再承载项目：组态工作台只在 query 里保留 `tool` / `view` / `dash` / `mode` / `standalone`，租户走请求头 `tenant-id` / `visit-tenant-id`。

## 侧栏右键菜单管理

侧栏能力通过 `LAYOUT_SIDEBAR_MENU_ADMIN_SLOT` 与 `LAYOUT_SIDEBAR_MENU_SORT_SLOT` 两个 Symbol 扩展点注册。`system-user` 通过 `./layout-plugin` 自动注册右键管理层和排序工厂；`AdminLayout` 不 import 系统页面，没有插件时导航保持只读。导航树到菜单项的映射（含 `data.menuId/menuType/menuParentId` 透传）仍在 `menuItems.ts`。

## 页签状态

多页签状态（身份、固定首页、批量关闭、刷新计数）收在 `usePageTabs.ts`，纯函数仍在 `pageTabs.mjs`；布局只渲染并转发命令。

## 设置中心扩展

设置页签通过 `SettingsTabContribution` 注册到 `LAYOUT_SETTINGS_SLOT`，配置数据本身通过设置中心的
`CustomConfig<T>` 注册；两者分离，页签只负责 UI，配置只负责默认值、归一化和用户偏好持久化。
注册应使用当前 Cordis Fiber 的 `registerSettingsTab(ctx, contribution)`，卸载插件时页签自动回收。
