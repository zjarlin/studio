# 运行态与发布页功能包（@zjarlin/scada-runtime）

「图纸跑起来」的那一半：运行态画面（`ProjectDrawing`，绑定实时读数、轮询接口资产、表单仓库、
点击弹窗）、发布快照页与组件事件（`PublishedPage`）、变量/函数资产与运行控制、变量历史、
以及两个页面（桌面首页、已发布页面）。趋势、资产检索、安全域三块纯能力也在这里。

单独成包的理由是**它会被「只读宿主」单独安装**：发布出去的页面只需要运行器，不需要画布编辑器
的属性面板与图元编译器。把它留在 `scada-ui` 里，每个对外发布页都要连带下载整套编辑依赖；
反过来编辑器不依赖运行器，`scada-editor` 与 `scada-runtime` 只有 `IndustrialLibrary` 这一处交集。

## 目录

| 路径 | 职责 |
| --- | --- |
| `frontend/project-assets/ProjectDrawing.vue` | **画面宿主**：2D 运行时为 `IndustrialLibrary` 注入读数、运行事件、数据绑定和表单仓库。`sceneView=3d` 时保留隐藏的 2D 编辑器，不启动其运行动作与轮询；编辑使用受控 `IndustrialWorkbench`，运行使用只读 `IndustrialViewport`，共用 `industrialScene`。事件动作的资产引用候选（`screens` / `flows` / `scripts`）也从这里按 kind 交给编辑器 |
| `frontend/project-assets/DrawingBindingDialog.vue` `DrawingPointBinding.vue` `DrawingApiBinding.vue` `ResourceBindingEditor.vue` | 数据绑定三入口：设备点位 / 租户变量 / 接口资产 |
| `frontend/project-assets/ProjectResources.vue` | 变量与函数资产表（`kind: 'VARIABLE' | 'FUNCTION'`），含取数与保存；标识只读回显 |
| `frontend/project-assets/asset-key.mjs` | 变量/函数标识派生：`assetCodeFromName`（名称 → 拼音，上限 80）+ `sharedAssetCodes`（画面之外共用一个撞名命名空间） |
| `frontend/project-assets/VariableRuntimeControls.vue` `VariableHistory.vue` `ResourcePreview.vue` | 变量运行开关/周期/保留天数、历史查询、资源预览 |
| `frontend/project-assets/pageDataProvider.ts` `layoutWidgets.ts` | 页面控件取数仓库（经 `ScadaPageDataService` 取数）、布局图元的子请求。**读走登记、写走业务端点**，见下节 |
| `shared/index.ts` | 服务契约与模型：`ScadaRuntimeService` / `ScadaPageDataService` / `ScadaAssetService` 三个抽象类 token，以及读数、历史、资产分页等类型 |
| `shared/api.ts` | 三个契约的 HTTP 默认实现（`@inject(HOST_REQUEST_CLIENT)`）；宿主装上本包即得实现 |
| `frontend/published-pages/PublishedPage.vue` | 发布快照页：按 `code` 解析唯一发布页，渲染不可变快照，不读草稿 |
| `frontend/cockpit/` | 本包提供给「驾驶舱」槽位的两个呈现器：`contributions.ts`（发布页，读快照）+ `live-screen.ts`（工作台画面，读编辑中的图纸）。各为一条市场条目，可分别装卸 |
| `frontend/cordis-plugin.ts` | 市场入口：把上面两个呈现器装进各自的子 Fiber（`scada/cockpit-canvas` / `scada/cockpit-live-screen`），装卸互不影响 |
| `frontend/published-pages/component-events.mjs` | 组件事件：`componentEvent`、`homeOpenTarget`、`homeOverviewRoutes`（纯函数，有本机用例） |
| `frontend/capabilities/trend/trend.mjs` | 趋势与历史回放的纯计算（数值/布尔/数字串才可绘，其余视为断点） |
| `frontend/capabilities/asset-filter/asset-filter.mjs` | 位号与函数的检索排序（词元「与」匹配，一个租户最多 1000 条） |
| `frontend/capabilities/security-scope/security-scope.mjs` | 安全域判定与审计留痕（点、电子签名、配方、窗口对象等作用域） |
| `frontend/components/Echart.vue` | 运行态图表组件（只注册用到的图表与组件） |
| `frontend/views/scada/home/index.vue` `published/index.vue` | 页面，见下表 |

## 页面来源：读走登记、写走业务端点

`page-widgets` 的图元（查询栏 / 表格 / 表单 / 分页 / 布局）不认「这张表叫什么」，
只认一个**来源标识**。标识到真实端点的映射只有两处，都在这里收口：

| 环节 | 端点 | 说明 |
| --- | --- | --- |
| 读 / 元数据 | `runtime-crud/<code>/page`、`runtime-crud/<code>/metadata` | 走登记表 `runtime_resource`。列名、枚举、必填、只读、查询字段全部来自登记，画布上不用手抄 |
| 写 | **登记里 `option.writePath` 声明的业务端点** | 没声明才回落 `runtime-crud/<code>/create|update|delete` |

### 为什么写侧不能一律走 runtime-crud

`runtime-crud` 只会写「裸表」。而 `system_dept` 的 `leaf_flag`、`system_role` 的菜单关联、
`system_user` 的密码摘要与四张关联表、`system_tenant` 的连带六表更新，都在业务端点里。
让 `runtime-crud` 再写一遍就是**第二条写路径**，两条各自漂移 —— 界面改一次名字把 204 条
菜单授权清空这种事就是这么来的。

所以登记用 `option.writePath` 说清楚「这个资源的写该打哪」：

```jsonc
"writePath": {
  "create": "/system/post/create",                    // 站内绝对路径，动词只认 POST/PUT/DELETE
  "update": "/system/post/update",
  "remove": "/system/post/delete?id={id}"             // {id} 由行主键替换，缺主键当场报错
}
```

形状校验在 `shared/page-source.mjs` 的 `normalizeWritePath()`：只认站内绝对路径
（拒 `//host` 与 `http://`），动词只认 `POST` / `PUT` / `DELETE`（传输层没有 `patch` 的封装）。
`pageSourceWritePath()` 负责按 `action` 取路径、替换 `{id}`。

### 读侧的 `metadata` 是「没手抄时才用」的那一层

`descriptorOf()` 每个来源只拉一次 `metadata`，失败**不抛** —— 一张画面上某个节点来源暂时
不可读，不该让整张画面白屏，退回手写配置即可。拉到了就经 `withMetaConfig()` 把登记声明
（列 / 查询字段 / `writePath`）提升进节点配置；节点自己写了就以节点为准。

`configOf(nodeId, sourceOverride)` 的第二参数给「请求显式带来源」的调用点：布局会把来源
统一写在布局节点上，子控件上抛的来源可能与节点配置不同，这时要按**请求实际打的来源**取登记。
来源被覆盖时只丢 `columns` / `queryFields` / `sourceDescriptor`（它们是给原来源手抄的，
套到另一个来源上会「按 A 的列去渲染 B 的行」），`writePath` / `rowKey` / `pagination` 这些
节点级行为声明**保留**。

### 加一个可编排页面不改平台代码

1. 迁移里往 `runtime_resource` 插一条登记（列 + `permissions` + `option.writePath` + `menu`）；
2. 画布上拖查询栏 / 表格 / 表单 / 布局，`source` 填那个 `code`。

端点侧的权限码是前置条件：`permissions.read` 要真有一个 REST 权限码，否则登记能存进去、
画布上打出来是 403。本仓已有先例见
`backend-ts/migrations/host/{postgres,sqlite}/V20261220_100000__system_page_sources.sql`。


## 页面

| 页面 | 组件路径 | `v-meta` | 说明 |
| --- | --- | --- | --- |
| 首页 | `frontend/views/scada/home/index.vue`（`ApplicationHome`） | `name: '首页'`（**无 `parentName`**，顶层菜单） | 渲染 `CockpitPanel`：按用户偏好（`custom.cockpit`）选一份画面；没选过时回落到发布页呈现器的 `home_overview` |
| 移动端首页 / 我的 | 已迁到 `@zjarlin/mobile-ui`（`frontend/views/mobile/{home,me}/index.vue`） | `parentName: '移动端'`、`name` | 目录 `/mobile`、页面 `/mobile/{home,me}`，由文件夹位置推导 |
| 已发布页面 | `frontend/views/scada/published/index.vue`（`ScadaPublishedPage`） | `parentName: '组态'`、`name: '已发布页面'` | `code` 取路由末段，菜单被移动后仍能命中唯一发布页 |

「组态」目录的 URL 取文件夹名（本包两页都在 `scada/` 下 → `/scada`），本包页面只写
`parentName` + `name`。**菜单树上的字段写在锚点上，页面形状（`keepAlive`）写在同文件的
`defineOptions` 里** —— 源码仍是唯一事实源，只是分两处，各有归属：

| 页面 | `v-meta` 里额外写的（位置与身份） | `defineOptions` 里额外写的（页面形状） |
| --- | --- | --- |
| `scada/home/index` | `path: '/home'`、`permission: 'scada:page:home_overview:view'` | `keepAlive: false` |
| `scada/published/index` | `hidden: true` | `keepAlive: false` |

首页是**顶层页面**（没有 `parentName`），所以 `path` 要写绝对地址；`published` 挂在
`/scada` 下，`path` 由文件位置推导为 `published`。

移动端页面（`mobile/home` / `mobile/edit` / `mobile/me`）已迁到 `@zjarlin/mobile-ui`，不在本包：
它们的锚点只有 `name` + `parentName`，URL 由文件夹位置决定（目录 `/mobile`、页面 `/mobile/{home,edit,me}`），
`defineOptions({ layout: 'mobile' })` 让它们渲染在移动壳里（旧写法 `mobileScreen: true` 采集期仍读，但门禁会报）。
本包仍负责桌面侧的首页。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-editor` | `peerDependencies` | 运行态复用 `IndustrialLibrary`（`mode: 'run'`）与 `useDrawingRuntimeEvents` |
| `@zjarlin/scada-host` | `peerDependencies` | 运行/发布端点、资产接口、身份、表单提交、词条（本包引用最多） |
| `@zjarlin/ui-foundation` | `peerDependencies` | `value/identifier` 与 `value/name-identifier`：变量/函数标识的全仓唯一派生规则 |
| `@zjarlin/scada-kernel` | `peerDependencies` | 读数、运行态仓库、数据绑定、脚本、场景校验 |
| `@zjarlin/scada-widgets` | `peerDependencies` | 图元插件清单与页面控件图元 |
| `@zjarlin/scada-symbols` | `peerDependencies` | 全局图元的合并入口（`mergeGlobalSymbols`） |
| `@zjarlin/canvas-kernel` | `peerDependencies` | 画布事件、插件类型、页面控件请求形状 |
| `@zjarlin/online-openapi-ui` | `peerDependencies` | 接口资产的变量校验规则 |
| `echarts` `element-plus` | `peerDependencies` | 图表与界面 |
| `vue` `vue-router` | `peerDependencies` | 组件与路由（`PublishedPage` 按已注册路由跳转） |
| `@zjarlin/cordis-ext` | `peerDependencies` | `useService` 取服务、`@Single`/`@inject` 装配默认实现 |
| `@zjarlin/ui-kit` | `peerDependencies` | `HOST_REQUEST_CLIENT` 传输契约与通用组件 |

方向：**只能依赖 `scada-editor` / `scada-host` / `scada-kernel` / `scada-widgets` / `scada-symbols`**。
`scada-editor` 不依赖本包；`scada-ui` 依赖本包但不反向。

## 边界

- 不做编辑：不出现属性面板、图元编译器、撤销栈；编辑在 `scada-editor` / `scada-symbols`。
- 不做存储：读数、历史、发布快照全部经 `shared/index.ts` 的服务契约，端点只在 `shared/api.ts` 出现一次
  （`code` 由路由给出）。页面里既没有 URL 也没有 `request.xxx` 调用。
- 不做第二个执行引擎：运行事件与脚本执行沿用 kernel 的解释器与服务端 `RUN_SCRIPT`。
- 不写数据副本：图纸只保存绑定的资源编码、记录主键、字段与时间范围，不保存数据值、地址或凭据。
- 不做菜单拼接：`OPEN_SCREEN` 只按**已注册路由**跳转，不拼 `/scada/published/<code>`；未授权/未发布/歧义/无菜单
  都保留当前运行器并给页内提示。
- 不做全屏/水印等宿主外观：由装配壳提供。
- 绑定向导与运行弹窗里的控件一律来自 Element Plus（`ElDialog` / `ElSelect` / `ElInput` /
  `ElButton`）：原生 `select` 的弹层由浏览器绘制，深色画面下会掉出一块白底。五条约束：
  - 不写「类 + 类型」选择器（`.drawing-binding-dialog input` 会盖掉 `.el-input__inner`，
    需要写原生控件皮肤时用 `:not([class*='el-'])` 排除组件库节点）；
  - `el-input` 是受控组件，要保留「失焦提交」必须持草稿（见 `DrawingPointBinding` 的
    `fieldDraft`、`ResourceBindingEditor` 的 `code`/`mode` 草稿），只传 `model-value` 会逐帧被重置；
  - `el-select` 的空串表示未选（不是 `undefined`），候选项里补 `value=""` 的占位项。
  - 弹层 teleport 到 body，各自的 `--el-*` 映射写在 `scada-theme.css`（`.drawing-binding-dialog`），
    新增浮层时把根类名加进那份选择器列表。
  - `plain` 变体（删除类按钮）的底与描边是 `--el-color-<kind>-light-N` 这些**浅色阶**，
    光映射 `--el-bg-color` / `--el-border-color` 不够：深色面板里会掉出白底粉边的按钮。
- 移动端组件由消费宿主统一注册；本页面使用宿主全局安装的 Vant `van-nav-bar`，功能包不直接依赖或安装 Vant。

## 验收

```bash
cd /path/to/<repo>
node --test studio/packages/biz/scada-runtime/tests/component-events.test.mjs
```

本机最近一次实测：`# pass 2 / fail 0`。其余能力是纯函数但只在宿主脚本中被断言，
浏览器与接口契约验证在 182 TeamCity 执行：

| 内容 | 命令 |
| --- | --- |
| 类型检查与全量前端测试 | `cd ui && bun run typecheck && bun run test` |
| 发布页与页面符号 | `cd ui && bun run verify:page-catalog`、`bun run test:page-symbol-assets:browser` |
| 首页快照 | `cd ui && bun run verify:home-overview-symbol && bun run verify:home-overview-menu` |
| 数据绑定 | `cd ui && bun run test:data-binding && bun run verify:data-binding` |

### 画布运行视图

2026-12-14 在 182 TeamCity 主机的隔离目录，用 Bun 1.4.5、Node 22.23.3 和 Chromium 执行
`CHROMIUM_PATH=/usr/bin/chromium bun run --cwd ui test:canvas-scene-view:browser`，退出码 0，11/11 通过。
使用真实画布组件和夹具存储，验证运行前保存、3D 视口像素和相机拖动、刷新、退出以及 2D 运行。
[桌面视口](docs/4-runtime.png) · [手机尺寸视口](docs/5-runtime-mobile.png)

### 验收脚本要装 DI 容器

组件现在用 `useService(...)` 取运行态服务，而 `ui/scripts/**` 里的验收脚本没有 Cordis 根。
脚本的 `main.ts` 必须调 `ui/scripts/scada-di/fixture.ts` 的 `installScadaFixture({ request })`：
它用 `createDecoratedContainer()` 建容器、绑 `HOST_REQUEST_CLIENT`，再显式 `get` 三个 token
各一次。绑的是**生产 HTTP 实现**，只换传输层——这样验收同时覆盖「服务方法 → 端点」映射，
而不只是「页面能渲染」。

已接入：`data-binding`、`api-binding`、`page-filter-bar`、`canvas-form-state`、`runtime-fullscreen`、
`published-pages`、`home-overview-symbol`。`home-overview-symbol` 的传输层用裸 `prefix: ''`，
故意不进 `requests` 计数（否则同一请求记两遍，「首页只取一次数」的断言失效）。

上表的纯函数用例本地实测 `# tests 2 / pass 2 / fail 0`；其余是浏览器与接口契约验证，需 182 TeamCity 的产物。
