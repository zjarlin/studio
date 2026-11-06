# SCADA 页面包

文字生成三维场景位于 `scada/text-to-3d/index`。共用的绘图协议、CLI 和模型导出见 [text3d/README.md](src/text3d/README.md)。

通过 `pages.ts` 向宿主注册页面。依赖宿主提供 Vue 3、Element Plus、`@/config/axios`、`ContentWrap` 和 `Pagination`。

页面路径与后端菜单 `component` 一一对应，页面不得自行创建应用壳、路由器、登录态或权限存储。

工业图库与 Leafer 绘图组件见 [graphics/README.md](src/graphics/README.md)，包含 24 个工业矢量图元、工艺示例及可供 Agent 生成的绘图指令协议。宿主从现有组态页面消费组件，浏览器和桌面共用。

低代码大屏见 `src/dashboard/`：`dashboard.mjs` 是文档 schema 与指令的唯一事实源（同时随 JAR 发布），`charts.mjs` 输出 SVG 图表片段，`DashboardStage.vue` 负责编辑与运行态的同一套渲染，`DashboardEditor.vue` 提供组件面板、属性与数据绑定。宿主通过 `#binding` 插槽注入设备点位选择，不复制图元与协议。

页面入口统一位于 `src/views/scada/`，公开 `/pages` 的组件键直接对应 `scada/<feature>/index`，宿主无需补前缀或手动映射。
