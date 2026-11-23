# `@zjarlin/layout`

管理后台的通用布局包。这里提供侧栏、顶栏、页签、设置抽屉、首页装配态和页面缓存；业务页面、系统页面和宿主路由不属于本包。

## 使用边界

- 入口是 `frontend/index.ts`，组件子路径通过 `@zjarlin/layout/<file>` 使用。
- 布局通过 `@ui-kit/host` 读取宿主配置、会话、权限、词条和路由端口，不 import 宿主 `ui/src`。
- 租户选择器、菜单管理层和菜单排序能力通过 `extensions.ts` 的 Symbol 扩展点注册；本包不依赖 `system-tenant` 或 `system-user`。
- 插件从当前 Fiber 的 `ctx.layout.register(slot, contribution)` 直接注册，不按槽位另写转发函数。窄屏后台仍使用后台槽；声明 `defineOptions({ layout: 'mobile' })` 的业务页面使用独立 `MobileLayout`，消费 `MOBILE_HEADER_SLOT`、`MOBILE_FOOTER_SLOT`，并显示宿主全局注册的 Vant Tabbar（`/m/home`、`/m/profile`）。不按屏宽切壳或重复注册。
- 侧栏菜单右键管理的**状态机与展示件属于本包**（`frontend/sidebar-menu-admin/`，子路径 `@zjarlin/layout/sidebar-menu-admin`）；系统包只提供接 `MenuForm` 的装配件与排序工厂，不保留第二份实现。
- 主题样式仍由 `@ui-kit/styles/theme.css` 提供，本包只产出布局结构与行为。

## 生命周期

宿主先初始化配置中心，再发现各功能包的 Cordis 服务和布局扩展。登录后的 `SessionLayout` 负责装配授权路由，再按页面选择壳；公开页仍由宿主直接渲染。会话变更销毁旧壳与监听器，后台与业务页互跳不重复装配导航。

## 验证

宿主工作目录执行 `npm test`，其中应包含 `../studio/packages/common/layout/frontend/**/*.test.mjs`；类型检查和构建按宿主 `ui/AGENTS.md` 的 TeamCity 流程执行。
