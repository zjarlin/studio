# 页面宿主兼容层

本层供系统页面包调用，只做**接线**，不提供第二套应用壳，也不保存任何组件或工具的第二份实现。

- 组件唯一实现在 `@ui-kit/components/*`。`src/compat/index.ts` 只负责接线：把
  `<Auth>`/`<ContentWrap>`/`<Dialog>`/`<Drawer>`/`<DictTag>`/`<Icon>`/`<IconSelect>`/`<Pagination>`/`<Tooltip>`
  全局注册，注入权限端口，并保留 `v-hasPermi`/`v-hasRole` 的运行期兜底（已弃用；本仓已于 2026-11-16
  全部迁成 `v-if="$hasPermi([...])"`，构建期的 `demotePermissionDirectives()` 只给外来页面包兜底，见 `ui/AGENTS.md`）。
- 宿主能力经 `src/compat/host.ts` 的 `installHostPorts()` 注入 `@ui-kit/host` 的端口：
  配置、认证、字典、词条、权限、用户 store、缓存与组件映射、HTTP 客户端。必须在 `createApp()`
  之前（模块顶层或 bootstrap 最前）调用一次；重复调用是幂等的。
- 上传接口由入口 `app.provide(UPLOAD_FILE_API, FileApi)` 注入（见 `src/main.ts`），包内不 import `@/api`。
- `useI18n` 的旧页面文案位于本目录 `messages.ts`，其他键交给宿主 `src/locales`；
  页面 auto-import 的 `useMessage`/`useI18n` 来自 `@ui-kit/host`，`src/types/auto-imports.d.ts`
  与 Vite 的 `AutoImport` 配置保持一致，类型检查无需先启动 Vite。
- Element Plus 由应用入口安装；图标来自 `@element-plus/icons-vue`，图标集与解析在
  `@ui-kit/components/Icon/icons`。

`dataMode: demo` 允许页面演示操作；`api` 模式读取本应用 `${appConfig.appId}:session` 本地会话对象的 `accessToken`、`tenantId`、`permissions` 与 `roles`。权限缺失时拒绝操作；后端仍须执行真正的鉴权。会话变更后刷新页面。页面缓存使用独立的 `page-cache` 键，不会因刷新菜单缓存删除登录会话。

字典枚举与演示种子共用中立的固定值，宿主加载真实字典后经 `setDictMap` 整体替换同名类型。弹窗、标签与提示统一使用 Element Plus 主题变量，继承根节点的深色模式。

在模板根目录执行 `npm run typecheck`、`npm run lint`；在 CLI 生成结果中执行 `npm run check` 并检查真实页面交互。
