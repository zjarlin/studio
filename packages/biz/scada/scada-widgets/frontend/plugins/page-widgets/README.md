# 页面控件插件（page-widgets）

把设备/产品这类管理页面上的可见元素做成可拖拽的组态图元：分类树、筛选栏、查询栏、按钮、数据表格、资产表单。控件本身不认识业务接口，只按宿主注入的数据渲染，并把取数/动作请求上抛给宿主执行。

手写 `el-input` + 齿轮按钮那种「搜索框 + 管理分类」的写法，在这里就是拖一个**筛选栏**图元：分类下拉、关键词、维护入口都在属性面板里配。

## 文件职责

- `page-widgets.mjs`：**唯一事实源**。页面控件的数据来源目录（产品/设备）、查询字段、列定义与表单字段（含必填与长度约束）、`PAGE_WIDGET_SYMBOLS`、资产动作目录 `PAGE_ASSET_ACTIONS`、纯函数（查询归一化、分页摘要、分类树归一化与筛选、行归一化、表单默认值/按行取值/归一化/校验、请求协议）以及六个图元的几何定义 `PAGE_WIDGET_DEFINITIONS`。不引用 Vue，不访问网络。
- `page-widgets.mjs` 的**配置层**：`resolveQueryFields` / `resolveColumns` / `resolveRowActions` / `resolveTreeNodes` 统一「节点配置优先、未配置回落来源默认」；`normalizeQueryFields` / `normalizeColumns` / `normalizeActions` / `normalizeTreeItems` / `buildTreeFromItems` 负责去重、补默认与扁平项组装成树（父缺失、自引用、成环上提为根，不丢配置项）。查询区域与表格列就是按这份配置循环渲染出来的。
- `index.ts`：在几何定义上挂 Vue 组件与属性面板，导出 `PAGE_WIDGETS_PLUGIN`。
- `CategoryTree.vue`、`FilterBar.vue`、`QueryBar.vue`、`ActionButton.vue`、`DataTable.vue`、`AssetForm.vue`：控件组件；只读消费 `data`，通过 `request` 事件上抛意图。`AssetForm` 按来源字段渲染 Element Plus 表单，先在本地校验必填、数字与长度，提交后仍由宿主与服务端复核。
- `PagePanel.vue`：控件统一外观（面板、标题、状态与错误提示；取色来自 `graphics/scada-theme.css` 的 `--scada-widget-*` 令牌，深色与白天皮肤共用同一份组件），并输出 `data-page-widget`、`data-page-status` 钩子。
- `page-filter-bar.test.mjs`：筛选栏的配置归一化与分类树归一化测试（纯函数，`node --test` 直接跑）。

## 筛选栏（`page-filter-bar`）

一行三件：**分类下拉 + 关键词搜索 + 分类维护齿轮**。它和查询栏不是同一个东西：

| | 筛选栏 | 查询栏 |
|---|---|---|
| 提交方式 | 边输边筛（防抖）、选分类即时生效 | 填完字段点「查询」 |
| 适合 | 列表页顶部的常驻筛选 | 多字段组合查询表单 |
| 上抛的 `kind` | `query` / `action`（`category-manage`） | `query` / `reset` |

配置（属性面板）：`source`（筛哪个来源的列表）、`filterCategorySource`（筛哪一类分类，默认跟随 `source`）、
`filterKeywordPlaceholder`、`showFilterCategory` / `showFilterKeyword` / `showFilterManage`（三个显隐开关）、
`filterManageAction`（齿轮上抛的动作名，默认 `category-manage`）、`filterDebounce`（防抖毫秒，夹在 0–2000）。

三条设计约定：

- **关键词字段写进契约**：设备 → `deviceName`，产品 → `name`（`PAGE_FILTER_KEYWORD_FIELDS`）。
  字段名不在属性面板里手填，避免同一来源出现两种拼法。
- **`filterCategorySource` 与 `source` 解耦**：布局里左树是产品，但「筛设备要按设备分类」才是对的，
  所以下拉的分类来源独立配置；`none` 表示整行重排（分类与齿轮都不渲染，关键词吃掉整行）。
- **分类维护归宿主**：齿轮只上抛 `{ kind: 'action', params: { action: 'category-manage', payload: { kind } } }`，
  画布自己不请求分类维护接口。宿主用 `capabilities.categoryManager` 注入面板，未注入时齿轮静默无效；
  面板关闭后宿主发 `kind: 'category'` 让筛选栏重取下拉。

`data.categories` 是接口原始树的形态（宿主不转 value/label），归一化只在控件侧一处
（`normalizeCategoryTreeOptions`），避免「空分类」判定出现两套口径。


图元几何定义同时被桌面/浏览器 sidecar 读取，用于图纸校验与 SVG 导出；因此**不要**在 `index.ts` 里另写一份几何。

## 宿主需要提供什么

1. 数据：`DrawingCanvas`/`IndustrialLibrary` 的 `pageData` 属性，按节点 ID 提供 `{ tree, categories, rows, total, pageNo, pageSize, query, status, error }`；`categories` 是筛选栏的分类下拉选项（原始树），`status` 取 `idle|loading|ready|error`，失败必须在 `error` 里显式暴露，不要静默成空表。
2. 取数：监听 `request` 事件（`NodeDataRequest`：`{ nodeId, kind, params }`），由宿主完成鉴权、接口调用与错误提示。`kind` 为 `query/reset/refresh/select/category/action`；`category` 只会在分类维护面板关闭后出现（重取下拉）。
3. 首取时机：平铺（不在布局里）的筛选栏与分类树没有别的地方会调 `ensure`，画面加载时必须由 `seedPageWidgets` 统一登记 + 首次取数，否则下拉永远是空的。
3. 变更动作：`action` 类请求只应在运行态执行，设计态应忽略，避免误改业务数据。

iot-platform 的参考实现见 `scada-runtime/frontend/project-assets/pageDataProvider.ts` 与 `ProjectDrawing.vue`。

## 设计态与运行态

- `previewComponent: true` 让控件在设计态也挂载，用于所见即所得预览；设计态不接指针事件，节点选择与拖拽仍由 Leafer 编辑器负责。
- 运行态才派发变更动作；取数类请求在设计态同样执行，便于预览真实数据。

## 页面 = 多颗图元，不是一颗大图元

页面**不是**「一个 `page-crud-layout` 铺满整页」，而是「查询栏 + 数据表格 + 新增按钮 + 资产表单」
这样的**多颗独立图元**：每颗都能单独选中、单独调位置与尺寸、单独配来源与列，
`page-crud-layout` / `page-split-layout` 只是其中一种**可选骨架**（内部组合同一批控件）。

判据（也是「像不像一张假图」的判据）：

| | 单颗大图元 | 多颗图元 |
| --- | --- | --- |
| 画布上能选中查询栏吗 | 不能，它是布局组件内部 DOM | 能，它自己就是一颗节点 |
| 能只挪动表格吗 | 不能 | 能 |
| 运行态的控件是 DOM 还是图片 | 图片（静态 parts）压在 DOM 上 | 只有 DOM，没有中间那张图 |
| 换布局 | 换整页 | 换/去掉那一颗 |

迁移 `V20261229_100000__compose_page_screens.sql`（PostgreSQL / SQLite 各一份）把种子里的
十张页面按**它们自己的配置**展开：`showFilter` 才有筛选栏、`showCreate !== false` 才有新增按钮、
`writePath` 非空才有表单。`home_overview` 不动 —— 它是 `custom_home_overview` 源码包图元，
本来就该是一颗。

运行态的实现见 `scada-editor/frontend/graphics/DrawingCanvas.vue` 的 `.runtime-page-layer`：
普通页面控件按画布坐标定位，分配了布局区域的控件随布局排版，表单打开时在视口居中。
三条路径都挂真实 Vue 组件，画布上不再叠画它们的静态 parts。

### 查询分页表格：搜索区和内容区

拖入「查询分页表格」布局图元。在属性面板填入同一画面已有的节点 ID：搜索区填「查询栏」，
内容区填「数据表格」和可选的「操作按钮」。配置分别为 `searchNode`、`contentNode`、`toolbarNode`。
设计态仍可独立选择和编辑这几颗图元；运行态按区域摆放，数据和行内动作仍归原图元。
需要新增或编辑时，在画面保留同来源的资产表单，点按钮后在视口居中打开。
三个引用都留空时，旧布局仍使用内置的查询栏和表格。默认租户画面提供一个带区域引用的示例。

### 每颗图元都有自己的面板底色与边框

平铺之后每颗图元各是一块面板，**任何一块不透明白底都会吃掉那一角的画面背景**。
所以 `panelBackground` / `panelBorder` 不是布局图元独有的属性，而是**所有页面控件共有**：

| 值 | 含义 |
| --- | --- |
| 留空 | 跟随主题（`--scada-widget-bg` / `1px solid var(--scada-widget-border)`），**不写内联样式** |
| `transparent` | 透出画面背景（整页铺满时最常用） |
| `none`（边框） | 无边框，与相邻面板连成一片 |
| 任意 CSS 色值 | 该块面板的底色 |

「留空」与「写一个和主题同色的值」不是一回事：前者是真正的「不覆盖」，主题换了它跟着换。
实现上是 `PagePanel.vue` 的 `panelStyle` —— 只有显式配置过才产出 `style` 对象。

整张画面的背景则是另一层：工具栏「画面背景」→ 取色器 → 保存，落 `scadaDrawing.background`；
「跟随主题」把它清回 `null`（字段消失），不是存一份看起来一样的颜色。
浏览器验收：

- `ui/scripts/verify-screen-background.mjs` —— 画面背景入口、落库、跟随主题、面板底色透明化、
  运行态真的透出背景、非法值拒绝（10/10）。
- `bun run test:composed-pages:browser`（`ui/`）检查设计态仍可独立选择控件，运行态可以
  查询、重置和打开表单。租户页另验布局图元的区域位置、保存请求和保存后的列表刷新；
  保存请求由脚本截获，以便在共享验收环境运行。

## 配置属性（一切皆配置）

- 通用：`source`（`product` / `device`，决定接口与未配置时的默认字段）、`title`。
- 通用外观（**每个平铺图元都有**）：`panelBackground`（面板底色，留空跟随主题、`transparent` 透出画面背景）、`panelBorder`（面板边框，留空跟随主题、`none` 无边框）。
- 分类树：`subtitle`、`tree`（**左侧树数据**：`{ id, label, parentId }` 列表，配了就不再请求接口分类树；`id`/`parentId` 是 `kind: 'id'` 字段，字符串与数字都合法，统一按字符串归一化）。
- 查询栏：`queryFields`（**查询条件**：`{ key, label, placeholder, type, options[] }` 列表，查询区域按它循环渲染；`type` 为 `select` 时用 `options` 渲染下拉，无选项自动回落文本框；留空沿用来源默认字段）。
- 数据表格：`rowIndex`（显示行号）、`pagination`（显示分页）、`columns`（表格列：`{ key, label, width }` 列表，`width` 为 0 表示自适应；支持 `product.name` 这类路径字段）、`actions`（行内动作：`{ action, label }` 列表，留空不出操作列）。
- 按钮：`text`、`action`、`payload`、`source`（作用于哪个数据来源，例如“新增产品”）。
- 筛选栏：`filterCategorySource`（`product`/`device`/`none`）、`filterKeywordPlaceholder`、`showFilterCategory`、`showFilterKeyword`、`showFilterManage`、`filterManageAction`、`filterDebounce`（详见上节）。
- 布局里的筛选行默认**不出现**：`page-crud-layout` / `page-split-layout` 要打开 `showFilter: true` 才会渲染筛选行，既有画面不会因为升级多一行。
- 联动：源控件 `binds`（`{ port, to, input, map }`）；表格与查询栏另有 `metaRules`（命中时替换自身渲染的列/查询字段）。见下节「控件间联动」。
- 资产表单：`source`、`title`、`requiredOnly`；运行时用 Element Plus 弹窗、表单和栅格，宽屏两列，窄屏一列。
  `requiredOnly: true` 时登记 `rules[].required === true` 的字段留在主区并带红星，其余字段收进
  「展开更多字段（n）」折叠区，点一下即可展开填写（不删除字段）；默认 `false` 保持整表平铺。
  折叠只影响渲染分组：默认值、校验与提交体始终按全量字段算，展开后填的非必填值会随保存提交；
  校验失败落在折叠区时会自动展开。部门、岗位等表单不配就不受影响。
  `data.form` 提供打开状态、初值、保存状态与服务端错误。表单按新增和编辑各自的字段显隐与禁用位执行；
  保存只写可编辑字段，空数字、日期、枚举按 `null` 提交。资源登记可以声明 `emptyValue: null`，也可以用
  `writeProp` 指明定制业务写路径收取的字段名（例如租户套餐的读列 `packageId`、写字段 `tenantPackageId`）。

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
- 宿主（`scada-runtime/frontend/project-assets/pageDataProvider.ts`）：收到行选中后先记选中态（`selectedKey`，控件据此渲染选中行），再按 `binds` 把值写成目标节点的参数/元数据，最后让目标取数（表格与分类树会真的重查）。悬空目标直接忽略，配置错误不升级成运行时异常；「重置」会把绑定写入的条件一起清掉。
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

租户画布修复验收（2026-12-04 实测）：okm182 TeamCity agent 隔离目录，Bun 1.4.2。

- `ui/`：`CHROMIUM_PATH=/usr/bin/chromium bun run test:page-crud-layout:cancel:browser` 退出码 0，
  Chromium 8 项通过，覆盖视口居中、双栏及窄屏折行、必填校验、保存、取消和分页。
- `backend-ts/`：`bun run test --test-name-pattern '空库能跑完全部迁移'` 退出码 0，
  SQLite 全链回放通过，核对默认租户画布草稿、发布快照及套餐字段。隔离后端实际调用
  `POST /system/tenant/create`、`PUT /system/tenant/update` 均成功，列表回读联系人且过期时间为 `null`。
- `backend-ts/`：用临时 PostgreSQL 16.15，设置 `DB_DIALECT=postgres`、`DATABASE_URL` 后执行
  `bun --env-file=../.env --env-file=../.env.dev src/cli.ts migrate`，退出码 0，执行 460 条迁移。
  回查默认发布快照和草稿均含 CRUD 区域，套餐写字段为 `tenantPackageId`。

在父仓 `ui` 执行：

```bash
bun run verify:page-filter-bar    # 单元测试 + 浏览器验收 + 负样本，一条命令全跑
bun run test:page-filter-bar      # 只跑纯函数测试（node --test）
bun run test:page-filter-bar:browser   # 只跑浏览器验收（真 Chrome + Playwright）
bun run test:page-filter-bar:negative  # 负样本：证明分类断言会红
bun x --no-install vue-tsc --noEmit   # 类型
```

浏览器验收的夹具在 `ui/scripts/page-filter-bar/`（`flat` 与 `layout` 两个场景，覆盖平铺与布局内两种画法），
证据落在 `ui/artifacts/page-filter-bar/`（截图 + `results.json` 里的逐条断言与请求记录）。
负样本把分类树接口换成空数组，要求**恰好**「点分类名字＝选中」变红、`errors` 为空——
绿的那几条必须仍然绿，否则负样本证明不了任何东西。

两条踩过的坑（改这个脚本前先读）：

- **只改 `#hash` 的 `page.goto` 不会重新加载文档**，场景参数写在哈希里就永远只有第一个场景在跑。
  每次进场景必须带一个不同的 query。
- **依赖预构建会在运行中触发整页 reload**：`noDiscovery: true` + 显式 `include` 清单是前提。
  默认扫描会爬整个 `server.fs.allow`，撞上本页用不到的 `three` / `@baklavajs` 就整体跳过预构建，
  于是首屏请求翻倍、断言「恰好取一次分类树」在冷缓存时必红。

浏览器验收原用宿主 `scripts/scada-page-widgets.e2e.cjs`（Playwright Noble，需先启动宿主或 dev server）（该脚本已于 2026-10-31 随 iot-platform/ui 夹具清理移除）。

### 布局子控件的请求必须真的到宿主手里

`page-crud-layout` / `page-split-layout` 自己不取数，只把子控件（查询栏 / 表格 / 表单）的
`request` 转给宿主。这条链上**有两处会静默吞掉请求**，症状完全一样（点查询/翻页/取消没反应、
零报错），所以各有一条门禁：

| 写法 | 后果 | 判据 |
| --- | --- | --- |
| `emit('request', { kind, params: { part } })`（漏 `child`） | 宿主 `layoutChildRequest()` 判成「不是布局内部请求」，走布局节点自己那条路，而布局节点不在取数节点表里，请求原地丢弃 | `scada-runtime/tests/layout-widgets.test.mjs` |
| `@request="forward('form')"`（模板里**调用**工厂） | Vue 编译成 `$event => forward('form')`，每次事件重新调工厂、把返回的 handler 丢掉，`emit` 一次都不执行 | `ui/test/vue-event-handler-factory-guard.test.mjs`（静态，含历史写法自检）+ `ui/scripts/verify-page-crud-layout-cancel.mjs`（行为） |

```bash
bun run verify:page-crud-layout-cancel   # 静态门禁 + 行为验收，一条命令全跑
bun run test:vue-handler-factory         # 只跑静态门禁（能认出 2026-12-03 的写法）
bun run test:page-crud-layout:cancel:browser   # 只跑行为验收（真 Chrome + Playwright）
```

行为验收只挂 `PageCrudLayout` 本体（`ui/scripts/page-crud-layout-cancel/`），宿主替身按
`pageDataProvider` 的等价分支开/关表单，于是「新增 → 弹窗打开 → 取消 → 弹窗关闭」和
「查询 / 刷新 / 翻页」五条请求各自断言，不需要后端。机器上没有 `/opt/google/chrome` 时用
`CHROMIUM_PATH=<chromium> bun run test:page-crud-layout:cancel:browser`。

桌面 sidecar 的图纸保存与导出回归在父仓 `backend/desktop` 执行 `node --test test/scada-views.test.cjs`。

## 查询栏的宽度与按钮位置

查询栏的声明几何是 **760 × 140**（`page-widgets.mjs` 的 `PAGE_WIDGET_DEFINITIONS`），
那是「两个字段 + 查询 + 重置」的实测下限。三字段页（`post-page` / `role-page` /
`tenant-page`）在这条宽度下**必然换行** —— 实测要 1000px 才排得下一行，
把查询栏本身加宽不是答案：图元几何是画布上的显式尺寸，用户可能已经按 760 摆好位置。

换行本身不是缺陷，缺陷是按钮组跟着第三个字段掉到**下一行的左端**，看起来像「按钮被挤掉了」。
`QueryBar.vue` 给 `.query-actions` 加了 `margin-left: auto`：单行时靠右，与生成页的表单
按钮位置一致；换行时落在最后一行的右端，不会顶在输入框旁边。
`ui/scripts/verify-composed-pages.mjs` 用真实 DOM 量「按钮组右端离面板右端 0–40px」
「按钮底部不越过面板底部」两件事守这条。

## 页面控件入口

页面控件是画面工作台调色板里的「页面」分类：打开 `/scada/screen`，
切到「画面」工具，拖出控件后在右侧属性面板配数据来源、查询条件、左侧树、表格列与动作。
独立的 `/scada/page-designer` 页面已删除——它复用的本来就是同一份 `ProjectWorkspace`，
单独成页只是多一条菜单和一层壳，`ProjectWorkspace` 的 `initialCategory` 属性仍可按分类聚焦调色板。
