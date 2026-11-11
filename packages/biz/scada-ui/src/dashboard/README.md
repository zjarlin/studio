# 可视化驾驶舱逻辑

大屏的可复用实现：schema、指令、图表面板、编辑/运行组件、工具栏与取数组合式函数。

宿主**不需要**再提供大屏页面。画面工作台（`/scada/screen`）的「大屏」工具直接复用本包内自带的 `DashboardWorkbench.vue`：`host/dashboard.ts` 的 `canvasDashboard()` 默认返回 `undefined`，`ProjectWorkspace.vue` 以 `canvasDashboard() ?? DashboardWorkbenchDefault` 兜底；宿主若要整体替换实现，调用 `configureCanvasDashboard(component)` 即可。

> 2026-11-11 起 `useDashboardWorkspace` / `useDashboardRuntime` / `DashboardToolbar.vue` 已从 `ui/src/features/dashboard/` 整体下沉到这里。搬移时只把宿主专属引用换成端口：`@/config/axios` → `@ui-kit/http`（宿主在 `ui/src/config/axios/index.ts` 里 `configureHttpClient()` 注入），跨包深层路径 → 包内相对路径。宿主侧不再保留任何大屏页面。

## 职责边界

- `useDashboardWorkspace.ts`：读取租户 `assets`，按 `kind` 分出大屏、画面、变量；新建、重命名、保存（携带 `expectedRevision`）、归档；409 时保留草稿。
- `DashboardToolbar.vue`：大屏工具栏只保留选择框与菜单按钮，新建（模板）/重命名/保存/删除/运行切换/全屏/复制链接走右键菜单（共用 `../workspace/WorkspaceContextMenu.vue`），入口事件由页面注入。
- `useDashboardRuntime.ts`：运行态聚合采样。同一批设备采样与租户变量同时供给全部组件，组件不各自请求设备接口。
- 能力实现不复制：schema、指令、图表面板、`DashboardStage.vue`、`DashboardEditor.vue`、`DashboardWorkbench.vue` 与本目录的三个文件同处一个包；宿主只做装配（或不装配），不写第二份。
- 工业图元来自 `graphics/catalog.mjs`；画面按 `kind=SCREEN` 资产读取；设备点位绑定复用 `project-assets/DrawingPointBinding.vue`。

## 运行态语义

- 组件绑定与画面共用同一协议，`drawingReadings` 是唯一的读数解释入口。
- 未绑定、无数据、坏质量、过期、未来时间一律显示离线；不使用零值或设计色。
- `SCREEN_REF` 只保存画面的引用与摆放，画面内容与变量绑定仍由画面维护，画面改动对所有引用大屏生效。
- 图表历史在当前运行会话内按变量累计滚动窗口（上限 240 点）；服务端历史复用画面 `/history` 端点，尚未接入。

## URL 契约

- 链接里**不再有** `project`：业务「项目」维度已退役，隔离走请求头 `tenant-id` / `visit-tenant-id`。
- `dash`：大屏资产 `code`，缺省时使用当前租户第一个大屏；「发布」复制的链接会落到当前或第一个大屏，不留空 `dash`。
- 作为画面工作台内嵌时，大屏由「画面」树选择并传入 `dashboardCode`，工具栏隐藏重复的选择框；保存/删除后向宿主发 `refresh`，只刷新画面树。
- `mode`：`edit`（默认）或 `run`。
- `standalone`：运行标记，`mode=run` 时由路由守卫自动补齐（`1`），不是展示开关——运行态本身即独立全屏展示（隐藏应用外壳与大屏工具栏，只留运行中的大屏与「退出运行／全屏」控制条）。
- `Com`：历史分享链接兼容，映射到内置大屏。

## 验证

在仓库根 `ui/` 执行：

```bash
cd ui
pnpm run typecheck
pnpm run build
node scripts/dashboard-toolbar.e2e.mjs
```

真实浏览器需登录后打开 `/scada/screen?tool=dashboards`（租户由顶栏切换器决定），覆盖新建、编辑、绑定、保存、刷新重开与运行态。
