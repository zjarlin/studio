# `@zjarlin/layout`

管理后台的通用布局包。这里提供侧栏、顶栏、页签、设置抽屉、首页装配态和页面缓存；业务页面、系统页面和宿主路由不属于本包。

## 使用边界

- 入口是 `frontend/index.ts`，组件子路径通过 `@zjarlin/layout/<file>` 使用。
- 布局通过 `@ui-kit/host` 读取宿主配置、会话、权限、词条和路由端口，不 import 宿主 `ui/src`。
- 租户选择器、菜单管理层和菜单排序能力通过 `extensions.ts` 的 Symbol 扩展点注册；本包不依赖 `system-tenant` 或 `system-user`。
- 主题样式仍由 `@ui-kit/styles/theme.css` 提供，本包只产出布局结构与行为。

## 生命周期

宿主必须先调用 `installHostPorts()`，再调用 `installLayoutPlugins(app, plugins)`，最后挂载 `AdminLayout`。插件由 Vite 的 `virtual:layout-plugins` 按宿主直接依赖自动发现；布局负责在组件卸载时清理窗口、全屏和页签相关监听器。

## 验证

宿主工作目录执行 `npm test`，其中应包含 `../studio/packages/common/layout/frontend/**/*.test.mjs`；类型检查和构建按宿主 `ui/AGENTS.md` 的 TeamCity 流程执行。
