# 组态装配壳功能包（@zjarlin/scada-ui）

组态能力的**装配壳**：工程工作台（画面/图元/接口/变量/函数/设备/流程/运行入口）、发布对话框、
模块入口 `module.ts`、以及「画面工作台」页面。装这一个依赖，就同时装上画面编辑、图元作者、运行态、
流程、FBD、CAD 与三维全部能力；壳本身不再实现其中任何一种。

> 本文件在 2026-11-17 按功能拆包后改写。旧版「一个包就是一套画布」已经不成立：图元编辑器、
> 脚本/HTML 图元原理、发布运行器分别搬到 `@scada-symbols`、`@scada-kernel`、`@scada-runtime`，
> 本包只剩装配与工作台。

```
common/canvas-kernel   通用画布引擎（Leafer 视口、插件注册表、模板编译器；零业务认知）
scada-kernel           场景协议 / 图元目录 / 运行读数 / 脚本（零 Vue、零 HTTP）
scada-host             注入的 request + identity、资产端点、发布页 API、词条
scada-widgets          图元实现（纯模板 + 少量 .vue）
scada-symbols          图元作者（源码包编译、图元编辑器、图库）
scada-editor           画面编辑器（画布 / 工具条 / 属性面板 / 组合图元）
scada-fbd              功能块图求值引擎与数据连线
scada-cad              DWG / DXF 导入
scada-3d               Three.js 视口与工业场景 DSL 编译
scada-flow             节点式流程画布
scada-runtime          运行态画面、发布页与变量运行
scada-ui               本包：装配壳（工作台 + 发布对话框 + 模块入口）
```

## 目录

| 路径 | 职责 |
| --- | --- |
| `frontend/module.ts` | **模块入口**：`createCanvasModule(host?)`、`canvasModule`、`CanvasModuleManifest`；re-export `configureCanvasModule` / `canvasApiBase` / `createAssetViewStore` / `configureCanvasWorkspace` / 类型与 `scadaMessages` |
| `frontend/workspace/ProjectWorkspace.vue` | 工作台容器：集合导航（画面/图元/接口）、编辑与运行切换、全屏、URL 同步、右键菜单；工具条含「设为驾驶舱」 |
| `frontend/workspace/screen-preset.mjs` | 新建画面的初始图纸预设（空白 / 16:9 驾驶舱 / 9:16 竖屏）与「工作台画面 → 驾驶舱」的纯规则，有本机用例 |
| `frontend/workspace/useProjectWorkspace.ts` | 工作台状态机：工具（`views`/`drawing`/`workshop`/`variables`/`functions`/`devices`/`flows`/`run-link`）、选中、保存、脏标记、深链接 |
| `frontend/workspace/DeviceWorkspace.vue` | 设备页：`live` / `history` / `query` / `operations` 四页签，含查询向导；发布 WoT 模型对话框的标识只读回显（键由服务端按文档 `title` 派生） |
| `frontend/workspace/ViewMatrix.vue` `WorkspaceExplorer.vue` `WorkshopPanel.vue` | 画面矩阵（SVG 缩略图）、目录树浏览器、图元/接口工坊面板 |
| `frontend/workspace/RuntimeControls.vue` `RuntimeEntryPanel.vue` `useRuntimeFullscreen.ts` | 独立运行态的退出/全屏、运行入口面板、浏览器全屏（只在用户手势内申请） |
| `frontend/workspace/WorkspaceContextMenu.vue` `context-menu.ts` | 右键菜单展示与键盘导航（命令由调用方解释） |
| `frontend/workspace/explorer-tree.mjs` | 目录树纯模型：三个根共用「目录 + 条目归属」，目录跟租户 `layout.explorer` 落库 |
| `frontend/workspace/query-sync.mjs` | URL 同步纯函数：该写哪些参数、是否真的变了（空值不落 URL） |
| `frontend/workspace/tool-route.mjs` | 旧工具深链接映射：`dashboards→drawing`、`symbols/apis/models→workshop` |
| `frontend/workspace/model-key.mjs` | 物模型标识只读回显：`modelKeyOfDocument` / `modelTitleOfDocument`，与后端 `modelKeyOfTitle` 同一套规则 |
| `frontend/workspace/drawing-preview.mjs` | 画面缩略图：与画布共用目录与 SVG 导出器，只读静态内容，不启运行态 |
| `frontend/workspace/screen-navigation.mjs` | `openDrawingScreen`：按 key 找到画面并切到运行态，找不到即回调 |
| `frontend/workspace/runtime-presentation.mjs` | 独立运行态 URL 契约：`mode=run` + `standalone=1` 可分享 |
| `shared/index.ts` | 服务契约与模型：`ScadaWorkspaceService` / `ScadaDeviceWorkspaceService` / `ScadaFlowService` / `ScadaWorkshopService` 四个抽象类 token，以及归档视图、设备/采样/工单、bundle 计划等类型 |
| `shared/api.ts` | 四个契约的 HTTP 默认实现（`@inject(HOST_REQUEST_CLIENT)`）。`ScadaFlowService` 的 `api()` 直接把租户流程资产接口包成 `FlowEditor` 的 `FlowApi`（打 `/iot/scada-asset/flows`），原先的 `frontend/workspace/flow-api.ts` 已并入这里 |
| `frontend/workspace/types.ts` | 切片私有类型（`CollectionState`、`NodeData`）：依赖切片内组件形状，不放包级 `shared` |
| `frontend/workspace/ProjectWorkspace.css` | 工作台布局样式 |
| `frontend/published-pages/PublishPageDialog.vue` | 发布对话框：选目标页、版本历史、发布与回滚（走 `scada-host/published-pages/api.ts`） |
| `frontend/capabilities/query-guide/` | 内置 SQL 查询向导纯逻辑（`QUERY_CATEGORIES`）+ `QueryGuidePanel.vue` |
| `frontend/capabilities/report-table/` | 报表表格纯逻辑：单元格格式、合并拆分、枚举表、变量/表达式输出 |
| `frontend/page-symbols/CanvasNavigationAdapter.vue` `PaginationAdapter.vue` | 独立源码图元的输入输出适配（缩放与分页），不改原组件语义 |
| `frontend/views/scada/screen/index.vue` | 「画面工作台」页面（唯一页面），渲染 `ProjectWorkspace` |

## 页面

| 页面 | 组件路径 | `v-meta` |
| --- | --- | --- |
| 画面工作台 | `frontend/views/scada/screen/index.vue`（`defineOptions({ name: 'ScadaScreenIndex' })`） | `parentName: '组态'`、`name: '画面工作台'` |

页面锚点：`parentName: '组态'`、`name: '画面工作台'`；`keepAlive: false` 属于页面形状，
写在同一文件的 `defineOptions({ name: 'ScadaScreenIndex', keepAlive: false })` 里。
「组态」目录的 URL 取文件夹名：本页在 `frontend/views/scada/screen/` 下，所以目录 `/scada`、页面
`/scada/screen`。同目录其余页面（`scada-runtime`、`scada-symbols`、`scada-3d` 的页面）也都在 `scada/`
这一层，自动共享 `/scada`，谁都不用写 `parent`。只有页面被拆到**别的顶层文件夹**时，门禁第九条才会
要求有人用 `parent` 钉住 —— 那种情况才会退回中文名拼音，才是要拦的。

`pages.ts` 只做静态收集（**可选**：不写时 `frontend/views/**` 全量按约定装配），写了就由
`package.json` 的 `./pages` 导出指向它：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

其他功能包各自导出自己的 `./pages`，宿主依靠 `dependencies` 里的包清单自动发现并合并菜单，不需要在
`scada-ui` 里再登记一遍。

## 安装（Vue 3 宿主）

```ts
// main.ts：必须在创建应用之前
import request from '@/config/axios'
import { createCanvasModule } from '@zjarlin/scada-ui/module'

createCanvasModule({
  request,                          // 任意实现 get/post/put/delete 的客户端
  identity: () => ({
    // 必须是「被访问租户」：切换租户后画面/变量/位号都落到新租户的数据域
    tenantId: getVisitTenantId() || getTenantId(),
    userId: userStore.getUser?.id,
    accessToken: getAccessToken()
  }),
  identityRevision: authRevision,   // 登录/租户切换时递增的 Ref
  apiBase: import.meta.env.VITE_API_URL || '/admin-api'
})
```

- `request`、`identity` 是**唯一注入点**；包内没有第二套 axios、token store 或租户选择状态。
- 不传 `host` 时只取清单：`createCanvasModule().plugins`、`pagesEntry: './pages.ts'`。
- `module.ts` 导入即完成两件全局接线：把 `htmlScriptEngine` 接到 canvas-kernel 的 HTML 图元注入点，
  并注册组件图元 `PROCESS_VALUE_COMPONENTS`（组件图元的实现只在装配处登记，资产里只存组件键）。

## 工作台与运行态

- 在左侧选中目录后可用标题栏的重命名按钮，也可右键选择「重命名目录」。图元分类和设备族目录的显示名称随租户布局保存，图元原有的分类与归属保持不变。
- 桌面侧栏和手机顶部都在「画面 / 图元工坊 / 接口库」间切换。GLB 是三维图元的外观来源，
  通过「图元工坊 → 3D 图元 → 新建 3D 图元 → GLB 素材」选择和预览，不占单独的目录根或工具页。
  编辑画面时左侧不再有第二套画面树，新建、搜索、回收站与画面管理动作集中在矩阵页。
- **画面编辑动作只占顶栏一行**：CAD 导入、转 3D、保存所选对象 / 保存整个画面由编辑器 Teleport 到
  顶栏的 `.drawing-action-host`，画布上方不再各占一条横条；画面名已在左栏选中项上，画布重复的标题行
  与 `1440 × 900` 尺寸标签一并去掉（尺寸仍随画面保存进资产 profile）。四个动作按钮等宽，顶栏按钮、
  图标按钮与单选组统一 24px 高，避免新动作与发布/模式控件各高一头。
- **仅新建空白画面显示「场景视图 2D / 3D」**。首次保存成功后收起；保存失败仍可切换。
  从矩阵、目录或链接重开任何画面（包括空图），以及从分区预设创建时，都不显示这组按钮。
  纯 2D 或纯 3D 画面按已保存内容打开，忽略旧浏览器偏好和不匹配的视图参数。混合画面尊重
  `sceneView=2d|3d`，未指定时默认 2D。组件渲染「自动 / DOM」与「转为 3D」不受影响。
  运行前保存修改，运行链接带上当前视图。3D 运行视口可旋转、缩放，不显示编辑工具。
- 左侧分栏里**单击一条条目就是打开它**：画面进画布，图元弹出 `SymbolEditorDialog`（2026-12-03 起，
  与画布上点节点弹属性面板同一语义）。图元的「打开」是独立的 `open-symbol` 事件，挂在行上的
  `click` 而不是 `select`：`Finder` 在选中没变化时不再发 `select`，否则关掉编辑器再点同一条会静默无反应。
  宿主用 `{ code, seq }` 传请求并在工坊回执后清空，所以双击不会重复初始化、换工具回来也不会凭空再弹一次；
  切到工坊这一步与 `select-tool` 共用同一个 Promise（`ensureWorkshop`），未保存确认只会弹一次。
- 左侧双栏导航（图标栏 + Finder 分栏）**折起只由折叠按钮决定**：进入画面、在画面之间切换、
  深链接进来都不改动折叠状态（2026-12-03 去掉「进画布自动折起」——用户按目录一张张看画面时，
  每点一张目录就自己合上，得再点一次才能挑下一张）。图标栏顶部常驻折叠按钮，展开/收起同一个位置，
  收起状态下点图标栏会先展开再切根。
- 旧深链接继续可用：`?tool=drawing|flows|workshop|variables|functions|devices|run-link`、
  `?view=`、`?workshopTab=symbols|apis`；`tool=dashboards` 归一到画面工作台（大屏按普通画面创建与运行）。
  `tool=models` 和 `tool=workshop&workshopTab=models` 自动替换成 `tool=workshop&workshopTab=symbols&symbolView=3d`，
  不新增历史记录；旧布局中只读的模型根不再参与目录归属。
- **失效的 `?view=` 只降级、不锁死整页**：画面清单按租户隔离，切换租户（或画面被删、链接来自别的租户）后
  URL 里的旧 id 必然查不到。这种情形退回本租户默认画面、摘掉死参数、页内给一条可关闭的提示；
  早先的实现直接 `throw`，异常被 `performChange` 写成 `operationError`，编辑区整块变成红色错误页，
  图元工坊/接口库也一起进不去（工坊没挂载，资产缓存又被租户切换清空，于是左侧目录停在「（空）」）。
  判据是纯函数 `query-sync.mjs` 的 `missingRequestedView()`，单测在 `tests/query-sync.test.mjs`。
- **每个工具页只在自己内部滚动，整页不滚**：工作台根已定高（`ProjectWorkspace.css` 的
  `flex: 0 0 auto` + `height: calc(100dvh - …)`），工具页再各自把「标题/工具行/分页条」固定、
  中间列表滚。三处容易复发的地方：①被定高且要内部滚动的网格必须显式
  `grid-template-rows: minmax(0, 1fr)`（只写列定义时隐式行是 `auto`，按内容长，多出的部分被
  `overflow: hidden` 静默裁掉）；②`min-height` 地板不能大于可用高度（设备左栏 240、设备列表 90、
  流程画布 200 是「还能用」的下限；以前 420/460/520 在 1024×768、1280×600、1366×700 各溢出一次）；
  ③Finder 每栏是「栏不滚、列表滚」，分页条 `flex: 0 0 auto` 常驻栏底 —— 整栏滚动时分页条会被
  内容顶到看不见的地方。形状由 `ui/test/workspace-height-guard.test.mjs` 守，含负样本自检。
- 左侧 Finder 每栏按 16 条分页（`Finder` 的 `pageSize`），栏底常驻「‹ 第几页 / 共几页 ›」：
  图元一栏 579 条时不加长滚动条。每栏独立页码、换根重置、跨页选中先翻页、
  `↑↓` 到页边界自动翻页，纯逻辑与用例在 `common/components/finder`。
- **画面/流程/运行预览共用同一个 `ProjectWorkspace`**，不存在第二套 SVG 设计器或第二套运行渲染器。
- 独立运行态由 `mode=run` 表达（`standalone=1` 自动补齐），进入后隐藏应用外壳与工作台；
  浏览器全屏只在用户手势内申请，深链接进入时保留右上角手动全屏按钮。
- **运行态必须把 `.workspace-body` 收回单列**：它的默认网格是 `auto minmax(0, 1fr)`
  （左导航 + 编辑器），而运行态模板里 `WorkspaceExplorer` 是 `v-if` 不渲染，只剩
  `.editor-surface` 一个子元素 —— 它落进第一列 `auto` 轨道，画布宽度又不是由内容撑出来的，
  `auto` 求值成 0，于是整块画布宽度归零：只剩空白页与右上角浮条，而设计态一切正常。
  窄屏（≤767.9px）因为媒体查询改单列反而「看起来正常」，最容易把人往图元/iframe 方向带。
  规则在 `ProjectWorkspace.css` 的 `.project-workspace--runtime .workspace-body`，
  门禁在 `ui/test/runtime-workspace-columns-guard.test.mjs`（缺这条规则立刻红）。
- 「已发布页面」的 `OPEN_SCREEN` 先向宿主解析唯一发布页，再按**已注册路由**跳转（末段标识匹配），
  菜单前缀被移动后仍能命中；未授权 / 未发布 / 歧义 / 无菜单都保留当前运行器并给页内提示。

业务数据、设备时序绑定与三维场景随画面保存，具体实现在 `@scada-runtime` 的 `ProjectDrawing`；
同画布 FBD 计算的引擎与连线浮层在 `@scada-fbd`；图元编辑与共享图库在 `@scada-symbols`。
本包只负责把它们的入口摆进工作台。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-editor` | `peerDependencies` | 画布与 `IndustrialLibrary`（工作台编辑区） |
| `@zjarlin/scada-runtime` | `peerDependencies` | 运行态画面与发布页 |
| `@zjarlin/scada-symbols` | `peerDependencies` | 图元工坊与图库 |
| `@zjarlin/scada-flow` | `peerDependencies` | 流程工具页 |
| `@zjarlin/scada-host` | `peerDependencies` | 注入的 request/identity、资产端点、发布页 API、词条（本包引用最多） |
| `@zjarlin/scada-kernel` | `peerDependencies` | 缩略图导出、场景类型、流程内核 |
| `@zjarlin/scada-widgets` | `peerDependencies` | 图元清单与页面控件 |
| `@zjarlin/canvas-kernel` | `peerDependencies` | 画布底座与插件契约 |
| `@zjarlin/ui-kit` `@zjarlin/icon-rail` `@zjarlin/finder` | `peerDependencies` | 卡片矩阵、内容容器、图标导轨、列浏览器、权限判定 |
| `@zjarlin/ui-foundation` | `peerDependencies` | `value/name-identifier`：物模型键的派生规则（与后端同源） |
| `@zjarlin/online-openapi-ui` | `peerDependencies` | 接口资产 |
| `vue` `vue-router` `element-plus` `@element-plus/icons-vue` | `peerDependencies` | 界面、路由、控件与图标 |
| `@zjarlin/cordis-ext` | `peerDependencies` | `useService` 取服务、`@Single`/`@inject` 装配默认实现 |

方向：**装配壳依赖所有功能包，任何功能包都不得反向依赖 `scada-ui`**。功能包之间也不通过本包互引。
`fbd` / `cad` / `agent` / `3d` 由编辑器或工具页在需要时按需引用，壳不为它们额外做一层包装。
本包的 `package.json` peer 列表会随后续装配收紧，**不要把它当成能力清单的最终版本**。

## 边界

- 不做画布实现：不存在第二套 `DrawingCanvas`；编辑用 `scada-editor`，运行用 `scada-runtime`。
- 不做图元编译：模板/HTML/SVG/源码包编译在 `scada-kernel` + `scada-symbols`。
- 不做三维实现：`scada-symbols` 按需载入三维图元，`scada-3d` 负责模型目录、Three.js 视口和 DSL 编译。
  工作台只保留图元工坊、接口库各自的草稿状态，不加载 GLB 或维护模型选中状态。
- 不做设备/流程引擎：设备页只调接口，流程执行在服务端。
- 不做请求注入实现：端点集中在 `shared/api.ts` 的四个服务实现里，页面只 `useService(token)`；
  页面里既没有 URL 常量也没有 `request.xxx` 调用。传输层是宿主绑定的 `HOST_REQUEST_CLIENT`。
- 不写数据库：资产、状态、变更历史、变量读数都在后端；前端不把图元或画面写进 localStorage。

## 验收

场景视图顶栏对照：上行为新建空白画面，下行为重开已有 2D 画面。

![工作台新建与重开画面时的顶栏](docs/scene-view-toolbar.png)

2026-12-14，`ui/` 目录下用 Playwright 经 CDP 连接构建机的隔离 Chromium 151，使用内存资产、
未连接生产库。`node scripts/verify-component-renderer-workspace.mjs`（8 项）、
`node scripts/verify-canvas-scene-view.mjs`（11 项）、`node scripts/verify-cad-3d.mjs`（8 项）
均退出 0。覆盖矩阵新建、首次保存、重开、旧链接纠正、CAD 转换以及桌面与手机 WebGL 渲染。

```bash
cd <repo>
node --test studio/packages/biz/scada/scada-ui/tests/explorer-tree.test.mjs \
           studio/packages/biz/scada/scada-ui/tests/query-sync.test.mjs \
           studio/packages/biz/scada/scada-ui/tests/tool-route.test.mjs
```

本机最近一次实测（2026-11-28）：三个文件合计 `# tests 27 / pass 27 / fail 0`。
（路径曾经漏掉 `biz/scada/` 这一层，照抄会得到 `Could not find …`。）

`drawing-preview.test.mjs` 直接 `node --test` 会报 `Cannot find package '@canvas-kernel/catalog'`：
它 import 的是源码别名，裸 `node` 不认别名。这不是用例失败，用宿主自带的别名运行器即可：

```bash
cd ui
node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-ui/tests/drawing-preview.test.mjs'
# 4 pass（2026-11-28 本机实测）
```

构建、类型检查与浏览器验证在构建机跑：

```bash
cd ui && bun run typecheck && bun run test && bun run build
# 页面包/菜单结构
bun run verify:page-catalog
```

结构门禁是纯 Node 脚本，本机可直接跑（不需要装依赖）：

```bash
cd <repo>
node studio/scripts/feature-package-check/cli.mjs
node docs/tools/check-feature-docs.mjs
```

本包全部用例走宿主的别名运行器：

```bash
cd ui
node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-ui/tests/*.test.mjs'
```

本机最近一次实测（2026-11-28）：功能包门禁通过（26 个页面包，包清单契约 / 半成品包 / 依赖声明 /
平行目录 / 跨切片引用 / 悬空引用 / 页面锚点与目录登记 全部为 0）；本包 5 个测试文件
`# tests 35 / pass 35 / fail 0`。

导航、旧模型链接和 GLB 选用的浏览器验收见[三维图元工坊](../scada-3d/frontend/graphics/industrial-symbols/README.md)。
