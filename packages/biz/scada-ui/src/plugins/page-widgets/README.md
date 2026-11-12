# 页面控件插件（page-widgets）

把设备/产品这类管理页面上的可见元素做成可拖拽的组态图元：分类树、查询栏、按钮、数据表格、资产表单。控件本身不认识业务接口，只按宿主注入的数据渲染，并把取数/动作请求上抛给宿主执行。

## 文件职责

- `page-widgets.mjs`：**唯一事实源**。页面控件的数据来源目录（产品/设备）、查询字段、列定义与表单字段（含必填与长度约束）、`PAGE_WIDGET_SYMBOLS`、资产动作目录 `PAGE_ASSET_ACTIONS`、纯函数（查询归一化、分页摘要、分类树归一化与筛选、行归一化、表单默认值/按行取值/归一化/校验、请求协议）以及五个图元的几何定义 `PAGE_WIDGET_DEFINITIONS`。不引用 Vue，不访问网络。
- `page-widgets.mjs` 的**配置层**：`resolveQueryFields` / `resolveColumns` / `resolveRowActions` / `resolveTreeNodes` 统一「节点配置优先、未配置回落来源默认」；`normalizeQueryFields` / `normalizeColumns` / `normalizeActions` / `normalizeTreeItems` / `buildTreeFromItems` 负责去重、补默认与扁平项组装成树（父缺失、自引用、成环上提为根，不丢配置项）。查询区域与表格列就是按这份配置循环渲染出来的。
- `index.ts`：在几何定义上挂 Vue 组件与属性面板，导出 `PAGE_WIDGETS_PLUGIN`。
- `CategoryTree.vue`、`QueryBar.vue`、`ActionButton.vue`、`DataTable.vue`、`AssetForm.vue`：控件组件；只读消费 `data`，通过 `request` 事件上抛意图。`AssetForm` 用 form-create 按来源字段渲染，先在本地校验必填、数字与长度，提交后仍由宿主与服务端复核。
- `PagePanel.vue`：控件统一外观（面板、标题、状态与错误提示；取色来自 `graphics/scada-theme.css` 的 `--scada-widget-*` 令牌，深色与白天皮肤共用同一份组件），并输出 `data-page-widget`、`data-page-status` 钩子。
- `page-widgets.test.mjs`：纯函数测试。

图元几何定义同时被桌面/浏览器 sidecar 读取，用于图纸校验与 SVG 导出；因此**不要**在 `index.ts` 里另写一份几何。

## 宿主需要提供什么

1. 数据：`DrawingCanvas`/`IndustrialLibrary` 的 `pageData` 属性，按节点 ID 提供 `{ tree, rows, total, pageNo, pageSize, query, status, error }`；`status` 取 `idle|loading|ready|error`，失败必须在 `error` 里显式暴露，不要静默成空表。
2. 取数：监听 `request` 事件（`NodeDataRequest`：`{ nodeId, kind, params }`），由宿主完成鉴权、接口调用与错误提示。`kind` 为 `query/reset/refresh/select/action`。
3. 变更动作：`action` 类请求只应在运行态执行，设计态应忽略，避免误改业务数据。

iot-platform 的参考实现见 `src/project-assets/pageDataProvider.ts` 与 `ProjectDrawing.vue`。

## 设计态与运行态

- `previewComponent: true` 让控件在设计态也挂载，用于所见即所得预览；设计态不接指针事件，节点选择与拖拽仍由 Leafer 编辑器负责。
- 运行态才派发变更动作；取数类请求在设计态同样执行，便于预览真实数据。

## 配置属性（一切皆配置）

- 通用：`source`（`product` / `device`，决定接口与未配置时的默认字段）、`title`。
- 分类树：`subtitle`、`tree`（**左侧树数据**：`{ id, label, parentId }` 列表，配了就不再请求接口分类树；`id`/`parentId` 是 `kind: 'id'` 字段，字符串与数字都合法，统一按字符串归一化）。
- 查询栏：`queryFields`（**查询条件**：`{ key, label, placeholder, type, options[] }` 列表，查询区域按它循环渲染；`type` 为 `select` 时用 `options` 渲染下拉，无选项自动回落文本框；留空沿用来源默认字段）。
- 数据表格：`rowIndex`（显示行号）、`pagination`（显示分页）、`columns`（表格列：`{ key, label, width }` 列表，`width` 为 0 表示自适应；支持 `product.name` 这类路径字段）、`actions`（行内动作：`{ action, label }` 列表，留空不出操作列）。
- 按钮：`text`、`action`、`payload`、`source`（作用于哪个数据来源，例如“新增产品”）。
- 联动：源控件 `binds`（`{ port, to, input, map }`）；表格与查询栏另有 `metaRules`（命中时替换自身渲染的列/查询字段）。见下节「控件间联动」。
- 资产表单：`source`、`title`；表单 rule 由来源字段生成并经 form-create 渲染，打开状态、字段值与错误由宿主的 `data.form` 提供（`{ visible, mode, id, values, errors, saving, error }`）。

以上列表属性都由 `PropertyContribution.kind === 'list'` 驱动：`canvas-kernel` 的 `config.mjs` 按 `itemSchema` 裁剪每项并补默认值，`graphics/PropertyListEditor.vue` 提供增删、上下移与递归嵌套渲染，因此**改配置不需要改 `page-widgets.mjs`**。标识类字段（分类 `id` / `parentId`）用 `kind: 'id'`：字符串与数字都合法，避免同一份配置因为接口返回数字、面板写入字符串而校验失败。

列定义是唯一事实源：宿主取数（`pageDataProvider`）与表格控件都用 `resolveColumns` 的同一份列定义做行归一化；`normalizeRows` 在列定义归一化后为空时回落来源默认列，不会把整表渲染成空单元格。

## 控件间联动（编排也配置化）

控件的每一项可见内容都能配之后，剩下的是「控件之间怎么连」。这一段同样做成配置，不写进控件代码。

- 输出端口（受限词表）：分类树 `categoryId`、查询栏 `query`、表格 `row`（行选中）。控件只上抛端口值，不做任何跨控件判断。
- `binds`（配在源控件上）：`{ port, to, input, map }`
  - `port`：触发端口，取 `row` / `categoryId` / `query`；
  - `to`：目标控件 ID（画布内节点的 id）；
  - `input`：目标端口。`params` 合并进目标的取数参数并参与元数据选择，`meta` 只参与元数据选择（例如「点这行 → 那边的列变了」但不想把它当查询条件）；
  - `map`：目标字段 ← 取值表达式。`row.<路径>` 取选中行字段、`value` 取端口标量、其余按常量文本；取不到值的目标字段整条跳过，不会把空值当成一次「清空条件查询」。
- `metaRules`（配在目标控件上）：`{ when: [{ field, equals }], columns, queryFields }`。首条命中的规则替换该控件自己渲染的列/查询字段；不配置或没命中就回落节点配置（**不配置等于既有行为**）。
- 宿主（`src/project-assets/pageDataProvider.ts`）：收到行选中后先记选中态（`selectedKey`，控件据此渲染选中行），再按 `binds` 把值写成目标节点的参数/元数据，最后让目标取数（表格与分类树会真的重查）。悬空目标直接忽略，配置错误不升级成运行时异常；「重置」会把绑定写入的条件一起清掉。
- 数据流向：`DrawingCanvas` 把 `pageData`（含 `meta`、`selectedKey`）注入控件，控件只读消费；取数、绑定与元数据计算全在宿主，控件不访问网络、不认识业务接口。
- 能力边界：可配的是**编排**（谁触发谁、传什么值、显示什么元数据）；join、聚合、分组统计这类**查询本身**仍由后端接口承担。
- 尚未实现：目标控件目前要手填节点 ID（没有节点选择器）；只做单跳推送，不做链式传播的显式声明；绑定图尚未在服务端保存边界复验（成环/悬空只在前端忽略）；表单字段暂不随元数据规则变化。

## 声明式动作与来源自描述

- 行内动作可以声明 `navigate`（`{ path, query }`）与 `request`（`{ url, method, data }`）：
  `query` / `data` 的值支持 `row.<字段路径>` 与 `input`（用户输入），由宿主在动作发生时用
  `resolveNavigateQuery` / `resolveActionRequestData` 解析。控件不自行跳转或发请求，
  `params.action` 仍是宿主判断「执行什么」的唯一依据；`confirm` 只描述提示文案。
- 页面来源可以自描述：节点 `config.sourceDescriptor` 声明
  `label / treeTitle / listTitle / queryFields / columns / requiredFields / fields`，
  内置来源不再是唯一选项。`resolvePageSource(source, config)` 优先采用资产声明，
  未声明的字段/列整体回落到内置来源；两者都没有时报中文错误，不静默取空数据。
- 表单字段的归属者是表单控件：`resolveFormConfig(nodes, source, triggerNodeId)` 优先返回同来源表单节点的配置，
  找不到才回落到触发节点。宿主打开表单时用它取配置，不要在表格节点上重复声明字段。
- 列声明带 `options` 时用 `columnDisplayValue(column, value)` 展示标签；未配置或未命中回落原值。

## 验证

在父仓 `ui` 执行：

```bash
corepack pnpm test                     # 含 page-widgets.test.mjs
corepack pnpm exec vue-tsc --noEmit -p tsconfig.canvas-kernel.json
```

浏览器验收原用宿主 `scripts/scada-page-widgets.e2e.cjs`（Playwright Noble，需先启动宿主或 dev server）（该脚本已于 2026-10-31 随 iot-platform/ui 夹具清理移除）。

桌面 sidecar 的图纸保存与导出回归在父仓 `backend/desktop` 执行 `node --test test/scada-views.test.cjs`。

## 页面控件入口

页面控件是组态工作台调色板里的「页面」分类：打开 `/scada/project`（或 `/scada/screen`），
切到「画面」工具，拖出控件后在右侧属性面板配数据来源、查询条件、左侧树、表格列与动作。
独立的 `/scada/page-designer` 页面已删除——它复用的本来就是同一份 `ProjectWorkspace`，
单独成页只是多一条菜单和一层壳，`ProjectWorkspace` 的 `initialCategory` 属性仍可按分类聚焦调色板。
