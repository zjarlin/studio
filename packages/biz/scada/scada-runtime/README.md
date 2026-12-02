# 运行态与发布页功能包（@zjarlin/scada-runtime）

「图纸跑起来」的那一半：运行态画面（`ProjectDrawing`，绑定实时读数、轮询接口资产、表单仓库、
点击弹窗）、发布快照页与组件事件（`PublishedPage`）、变量/函数资产与运行控制、变量历史、
以及五个页面（桌面首页、移动首页、桌面个人中心、移动个人中心、已发布页面）。趋势、资产检索、安全域三块纯能力也在这里。

单独成包的理由是**它会被「只读宿主」单独安装**：发布出去的页面只需要运行器，不需要画布编辑器
的属性面板与图元编译器。把它留在 `scada-ui` 里，每个对外发布页都要连带下载整套编辑依赖；
反过来编辑器不依赖运行器，`scada-editor` 与 `scada-runtime` 只有 `IndustrialLibrary` 这一处交集。

## 目录

| 路径 | 职责 |
| --- | --- |
| `frontend/project-assets/ProjectDrawing.vue` | **运行态画面**：包 `IndustrialLibrary` 为 `mode: 'run'`，注入读数、运行事件、数据绑定、表单仓库与三维场景 |
| `frontend/project-assets/DrawingBindingDialog.vue` `DrawingPointBinding.vue` `DrawingApiBinding.vue` `ResourceBindingEditor.vue` | 数据绑定三入口：设备点位 / 租户变量 / 接口资产 |
| `frontend/project-assets/ProjectResources.vue` | 变量与函数资产表（`kind: 'VARIABLE' | 'FUNCTION'`），含取数与保存；标识只读回显 |
| `frontend/project-assets/asset-key.mjs` | 变量/函数标识派生：`assetCodeFromName`（名称 → 拼音，上限 80）+ `sharedAssetCodes`（画面之外共用一个撞名命名空间） |
| `frontend/project-assets/VariableRuntimeControls.vue` `VariableHistory.vue` `ResourcePreview.vue` | 变量运行开关/周期/保留天数、历史查询、资源预览 |
| `frontend/project-assets/pageDataProvider.ts` `layoutWidgets.ts` | 页面控件取数仓库（经 `ScadaPageDataService` 取数）、布局图元的子请求 |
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
| `frontend/views/scada/home/index.vue` `profile/index.vue` `published/index.vue` `mobile/home/index.vue` `mobile/profile/index.vue` | 页面，见下表 |

## 页面

| 页面 | 组件路径 | `v-meta` | 说明 |
| --- | --- | --- | --- |
| 首页 | `frontend/views/scada/home/index.vue`（`ApplicationHome`） | `name: '首页'`（**无 `parentName`**，顶层菜单） | 渲染 `CockpitPanel`：按用户偏好（`custom.cockpit`）选一份画面；没选过时回落到发布页呈现器的 `home_overview` |
| 移动端首页 | `frontend/views/mobile/home/index.vue`（`MobileHome`） | `parentName: '移动端'`、`name: '移动端首页'` | 使用 Vant 顶栏，并复用 `PublishedPage(code="home_overview")` |
| 移动端个人中心 | `frontend/views/mobile/profile/index.vue`（`MobileProfile`） | `parentName: '移动端'`、`name: '我的'` | 复用 `PublishedPage(code="profile")`，由移动 Tabbar 进入 |
| 个人中心 | `frontend/views/scada/profile/index.vue`（`ApplicationProfile`） | `name: '个人中心'`（**无 `parentName`**） | 渲染 `code="profile"` |
| 已发布页面 | `frontend/views/scada/published/index.vue`（`ScadaPublishedPage`） | `parentName: '组态'`、`name: '已发布页面'` | `code` 取路由末段，菜单被移动后仍能命中唯一发布页 |

「组态」目录的 URL 由 `scada-ui` 的 `scada/screen/index.vue` 里 `parent: '/scada'` 钉住，本包三页只写
`parentName` + `name`。**菜单树上的字段写在锚点上，页面形状（`keepAlive`）写在同文件的
`defineOptions` 里** —— 源码仍是唯一事实源，只是分两处，各有归属：

| 页面 | `v-meta` 里额外写的（位置与身份） | `defineOptions` 里额外写的（页面形状） |
| --- | --- | --- |
| `scada/home/index` | `path: '/home'`、`permission: 'scada:page:home_overview:view'` | `keepAlive: false` |
| `scada/profile/index` | `path: '/profile'`、`permission: 'scada:page:profile:view'` | `keepAlive: false` |
| `scada/published/index` | `hidden: true` | `keepAlive: false` |

首页与个人中心是**顶层页面**（没有 `parentName`），所以 `path` 要写绝对地址；`published` 挂在
`/scada` 下，`path` 由文件位置推导为 `published`。

移动端两页（`mobile/home/index`、`mobile/profile/index`）同样只写源码锚点：`path` 分别是
`/m/home` 与 `/m/profile`，沿用对应首页与个人中心的 `permission`，`hidden: true`（不进桌面侧栏，
但仍依赖菜单元数据同步与角色授权——隐藏不等于免授权）；`defineOptions({ layout: 'mobile' })`
让它们渲染在移动壳里（旧写法 `mobileScreen: true` 采集期仍读，但门禁会报）。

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
| 个人中心 | `cd ui && bun run test:profile-canvas:browser` |
| 数据绑定 | `cd ui && bun run test:data-binding && bun run verify:data-binding` |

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
