# `@zjarlin/layout`

管理后台的通用布局包。这里提供侧栏、顶栏、页签、设置抽屉、首页装配态和页面缓存；业务页面、系统页面和宿主路由不属于本包。

## 使用边界

- 入口是 `frontend/index.ts`，组件子路径通过 `@zjarlin/layout/<file>` 使用。
- 布局通过 `@ui-kit/host` 读取宿主配置、会话、权限、词条和路由端口，不 import 宿主 `ui/src`。
- 租户选择器、菜单管理层和菜单排序能力通过 `extensions.ts` 的 Symbol 扩展点注册；本包不依赖 `system-tenant` 或 `system-user`。
- 插件从当前 Fiber 的 `ctx.layout.register(slot, contribution)` 直接注册，不按槽位另写转发函数。窄屏后台仍使用后台槽；`route.meta.mobileScreen === true`（源码 `v-meta` 的 `mobileScreen`）或 `defineOptions({ layout: 'mobile' })` 的页面使用独立 `MobileLayout`，只消费 `MOBILE_HEADER_SLOT`、`MOBILE_NAV_SLOT`、`MOBILE_FOOTER_SLOT`。移动页底栏默认关闭，只有 `route.meta.mobileFooter === true` 时才渲染注册型底栏，或在没有注册型贡献且宿主已注册 `van-tabbar` 时渲染“主页 / 我的”两个固定项（`/m/home`、`/m/me`）；两个入口不读导航树，所以不是第二套菜单。不按屏宽切壳或重复注册。
- **菜单项只算一次。** `SessionLayout` 算好 `MENU_ITEMS`（`ComputedRef<NavigationItem[]>`）再注入；`AdminLayout` 与移动端任何导航条都读它。禁止在别处再遍历一次导航树 —— 那会多出一个「哪份数据说了算」的问题。显隐唯一判据是后端行的 `visible`（源码 `hidden`），没有 `mobileHidden` 这类字段，也没有按屏宽过滤菜单的写法；守卫是 `feature-package-check` 第十四条。
- 侧栏菜单右键管理在本包**只有扩展点接口**（`extensions.ts` 的 `LAYOUT_SIDEBAR_MENU_ADMIN_SLOT` / `LAYOUT_SIDEBAR_MENU_SORT_SLOT` 与 `SidebarMenuSort`）。通用弹层在 `@ui-kit/components/ContextMenu`，菜单域状态机与装配件在 `@zjarlin/system-user-ui`；本包不 import 系统包，也不复制其中任何一层。
- 主题样式仍由 `@ui-kit/styles/theme.css` 提供，本包只产出布局结构与行为。

## 生命周期

宿主先初始化配置中心，再发现各功能包的 Cordis 服务和布局扩展。登录后的 `SessionLayout` 负责装配授权路由，再按页面选择壳；公开页仍由宿主直接渲染。会话变更销毁旧壳与监听器，后台与业务页互跳不重复装配导航。

## 验证

宿主工作目录执行 `npm test`，其中应包含 `../studio/packages/common/layout/frontend/**/*.test.mjs`；类型检查和构建按宿主 `ui/AGENTS.md` 的 TeamCity 流程执行。
