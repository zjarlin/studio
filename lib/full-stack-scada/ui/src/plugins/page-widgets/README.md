# 页面控件插件（page-widgets）

把设备/产品这类管理页面上的可见元素做成可拖拽的组态图元：分类树、查询栏、按钮、数据表格、资产表单。控件本身不认识业务接口，只按宿主注入的数据渲染，并把取数/动作请求上抛给宿主执行。

## 文件职责

- `page-widgets.mjs`：**唯一事实源**。页面控件的数据来源目录（产品/设备）、查询字段、列定义与表单字段（含必填与长度约束）、`PAGE_WIDGET_SYMBOLS`、资产动作目录 `PAGE_ASSET_ACTIONS`、纯函数（查询归一化、分页摘要、分类树归一化与筛选、行归一化、表单默认值/按行取值/归一化/校验、请求协议）以及五个图元的几何定义 `PAGE_WIDGET_DEFINITIONS`。不引用 Vue，不访问网络。
- `index.ts`：在几何定义上挂 Vue 组件与属性面板，导出 `PAGE_WIDGETS_PLUGIN`。
- `CategoryTree.vue`、`QueryBar.vue`、`ActionButton.vue`、`DataTable.vue`、`AssetForm.vue`：控件组件；只读消费 `data`，通过 `request` 事件上抛意图。表单控件先在本地校验必填、数字与长度，提交后仍由宿主与服务端复核。
- `PagePanel.vue`：控件统一外观（深色面板、标题、状态与错误提示），并输出 `data-page-widget`、`data-page-status` 钩子。
- `page-widgets.test.mjs`：纯函数测试。

图元几何定义同时被桌面/浏览器 sidecar 读取，用于图纸校验与 SVG 导出；因此**不要**在 `index.ts` 里另写一份几何。

## 宿主需要提供什么

1. 数据：`DrawingCanvas`/`IndustrialLibrary` 的 `pageData` 属性，按节点 ID 提供 `{ tree, rows, total, pageNo, pageSize, query, status, error }`；`status` 取 `idle|loading|ready|error`，失败必须在 `error` 里显式暴露，不要静默成空表。
2. 取数：监听 `request` 事件（`NodeDataRequest`：`{ nodeId, kind, params }`），由宿主完成鉴权、接口调用与错误提示。`kind` 为 `query/reset/refresh/select/action`。
3. 变更动作：`action` 类请求只应在运行态执行，设计态应忽略，避免误改业务数据。

iot-platform 的参考实现见 `apps/iot-platform/ui/src/features/scada/project-assets/pageDataProvider.ts` 与 `ProjectDrawing.vue`。

## 设计态与运行态

- `previewComponent: true` 让控件在设计态也挂载，用于所见即所得预览；设计态不接指针事件，节点选择与拖拽仍由 Leafer 编辑器负责。
- 运行态才派发变更动作；取数类请求在设计态同样执行，便于预览真实数据。

## 配置属性

- 通用：`source`（`product` / `device`，决定接口、查询字段与列）、`title`。
- 分类树：`subtitle`。
- 数据表格：`rowIndex`（显示行号）、`pagination`（显示分页）、`actions`（行内动作，形如 `[{ action, label }]`）。
- 按钮：`text`、`action`、`payload`、`source`（作用于哪个数据来源，例如“新增产品”）。
- 资产表单：`source`、`title`；表单打开、字段值与错误由宿主的 `data.form` 提供（`{ visible, mode, id, values, errors, saving, error }`）。

## 验证

在父仓 `apps/iot-platform/ui` 执行：

```bash
corepack pnpm test                     # 含 page-widgets.test.mjs
corepack pnpm exec vue-tsc --noEmit -p tsconfig.canvas-kernel.json
```

浏览器验收（Playwright Noble，需先启动宿主或 dev server）：

```bash
IOT_E2E_URL=http://127.0.0.1:5331 node scripts/scada-page-widgets.e2e.cjs
```

桌面 sidecar 的图纸保存与导出回归在父仓 `apps/iot-platform/desktop` 执行 `node --test test/scada-views.test.cjs`。
