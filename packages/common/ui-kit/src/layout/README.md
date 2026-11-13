# 应用壳

壳按「一个文件只表达一件事」拆开，`AdminLayout.vue` 只做装配：

| 文件 | 职责 |
| --- | --- |
| `AdminLayout.vue` | 装配：导航数据、页签状态、缓存 key、`openSettings` 注入、KeepAlive、把四块拼起来 |
| `ShellSidebar.vue` | 侧栏：Logo + `NavigationMenu`，只渲染，跳转 / 排序 / 右键都可由上层 emit |
| `ShellHeader.vue` | 顶栏：折叠按钮 + 面包屑 + 租户 / 主题 / 全屏 / 设置 / 页面助手 / 头像 |
| `ShellFooter.vue` | 页脚：`footer · © 年份 站点名` |
| `useShellLayout.ts` | 折叠 / 移动端抽屉 / 全屏状态与三个监听器（组件不各自 addEventListener） |
| `TagsView.vue` | 页签条（独立的 DOM 结构与滚动逻辑，保持单独文件） |
| `SettingsDrawer.vue` | 设置抽屉（表单较长，保持单独文件） |
| `SidebarMenuAdminLayer.vue` | 侧栏右键弹层：把宿主的「打开表单 / 保存后重取导航」两个端口注入共享件 |
| `pageTabs.mjs` / `usePageTabs.ts` | 页签纯函数与状态（见下节） |
| `menuItems.ts` / `menuIcons.ts` | 导航树 → 菜单项映射、图标名 → 组件 |

状态与渲染的边界：`collapsed` / `isMobile` / `mobileMenuOpen` / `fullscreen` 只在 `useShellLayout` 里；
`ShellHeader` / `ShellSidebar` 不持有任何布局状态，只收 props + emit，所以移动端与桌面端可以给同一个按钮不同语义。

样式归属：令牌与页面骨架在 `../styles/`（`tokens` / `base` / `element` / `shell` / `page`），聚合入口是
`../styles/theme.css`（16 行，只做 `@import`，顺序不可调）。`shell.css` 里的类名只允许壳组件产出，
业务页面用 `page.css` 的公共类或自己的 `<style scoped>`。

`Logo.vue` 从应用设置读取名称与图标；`LogoPicker.vue` 支持选择本机 SVG / PNG / JPEG / WebP / ICO 并预览、
恢复默认（图标校验与解码的唯一实现在 `@ui-kit/utils/logoFile`，1 MB 上限）。`AppIcon.vue` 是左上图标与
设置预览共用的默认图标回退；`settingsSaveState` 把存储失败展示为「当前页面临时生效」。

页面用 `inject<() => void>('openSettings')` 打开设置。导航元数据由宿主路由随页面文件装配，
本目录不拥有业务菜单，也不依赖后端账号。

布局沿用「单列可折叠暗侧栏 + 顶栏 + 页签」，**不是** `ui-convention` 里的「导航导轨 + 树」两栏形态：
本仓一级菜单数量少、层级不超过 3 级，折叠后靠悬浮子菜单即可覆盖；换形态会同时改动宿主与模板，
且与既有站点的视觉基线不一致。这是有意的偏离，不是遗漏。

## 多页签与页面缓存

页签身份是 `route.path`（`pageTabs.mjs` 的 `tabKeyOf`），不是 `route.fullPath`：同一个页面里的 query 变化（组态工作台的 `tool` / `view` / `dash`）只更新该页签的落点，不新开页签。`upsertTab / withPinnedHome / applyTabCommand / closeTab` 都是纯函数，`pageTabs.test.mjs` 覆盖。

`KeepAlive` 的缓存 key 同样按页面身份算（`cacheKeyOf`），**不能**用 `fullPath`：组态工作台每切一次工具就换一个 `fullPath`，会在 `KeepAlive` 里堆出多个同名实例，每个实例各持一份 `tool` / 选中画面，路由一变它们全部 `onActivated`，各自把「自己那份」写回 URL，形成乒乓（点一下「大屏」会连着在 `drawing → dashboards → workshop` 之间跳）。

页面若确实以 query 区分「另一条记录」（典型是同类目下的不同详情，例如 `?id=`），在组件里声明即可：

```ts
defineOptions({ name: 'InfraJobLog', cacheQueryKeys: ['id'] })
```

也可以在路由 `meta.cacheQuery` 里声明（优先级更高）。默认不声明 = query 完全不参与缓存身份。路由名同样参与 key，且 `not-found` / `login` 不入缓存 —— 菜单路由是异步装配的，首帧可能先命中兜底路由，与真实页面同 path。

## 顶栏租户切换器

数据隔离只有租户一个维度（业务「项目」`iot_project` 已退役）。顶栏 `header-actions` 左边第一个是 `TenantSelect`，实现只在 `@zjarlin/system-tenant-ui`，宿主不存第二份当前租户状态 —— 真相源是会话里的 `visitTenantId`（没写过时等于会话租户 `tenantId`）。

- 只在壳内页面渲染（`route.meta.public` 为假）；组件自己再按 `GET:/system/tenant/**` 或超管收敛，没权限时整个下拉不出现。
- 切换只调 `setVisitTenantId(id)` 写会话：它递增 `sessionRevision`，组态画布的 `identityRevision` 随之重连，`KeepAlive` 里的旧实例也一并退场。
- `pageCacheKey` 里带上了 `getVisitTenantId()`：切租户后页面按新租户重新取数。只加 `watch` 不够——列表、选中项、草稿都是实例级状态，复用实例必串。
- URL 不再承载项目：组态工作台只在 query 里保留 `tool` / `view` / `dash` / `mode` / `standalone`，租户走请求头 `tenant-id` / `visit-tenant-id`。

## 侧栏右键菜单管理

侧栏右键的装配点收在 `SidebarMenuAdminLayer.vue`：它把「打开菜单表单」和「保存后重取导航树」两个宿主端口注入 studio 共享件 `@studio/system/system-user/src/components/sidebar-menu-admin`，`AdminLayout` 只负责把 `NavigationMenu` 右键命中的节点交给它。导航树到菜单项的映射（含 `data.menuId/menuType/menuParentId` 透传）在 `menuItems.ts`。

## 页签状态

多页签状态（身份、固定首页、批量关闭、刷新计数）收在 `usePageTabs.ts`，纯函数仍在 `pageTabs.mjs`；布局只渲染并转发命令。
