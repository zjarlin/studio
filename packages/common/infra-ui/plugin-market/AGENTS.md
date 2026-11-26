# plugin-market Agent 使用指南

`@zjarlin/plugin-market` 是前端 Cordis 微内核的插件市场能力，负责内置插件清单、插件安装/卸载和商店页面；它不负责业务 API、后端权限或页面菜单的第二套注册。

## 公共入口

- `.`：`frontend/index.ts`，导出 `pluginMarketRuntime`、`createPluginMarketRegistration`、`createInjectedPluginMarketRegistration`、`PluginMarket` 与两个组件 `PluginMarketPanel` / `PluginMarketLauncher`。
- `./pages`：页面目录入口，供宿主 `pageCatalog()` 收集插件市场页面。
- `./frontend/components/PluginMarketPanel.vue`：VS Code 风格的插件市场面板；`embedded` 形态供抽屉复用（不写路由 query、不重复标题行）。
- `./frontend/components/PluginMarketLauncher.vue`：顶栏入口按钮 + **居中模态**抽屉；壳把它 `contribute()` 成一条 `LayoutHeaderContribution`。抽屉不是贴右上的侧边栏——市场是「看完再决定」的浏览型面板，居中 + 遮罩才对得上模态语义。
- **默认隐藏的是内核接线，不是业务功能**：默认视图按**分类**过滤，判定只有 `isKernelPluginCategory()` 一处（`./shared`），`KERNEL_PLUGIN_CATEGORIES = ['platform','layout','developer']`。面板变量名 `showBuiltIn` 是历史遗留，语义是「显示内核条目」；开关默认关、不持久化。**禁止**改回按 `builtIn` 过滤 —— 那会把 `business` 类的内置功能（物联网产品与设备、装配页签）一起藏掉，用户只会以为功能没装（已发生过）。空态在「全部被内核过滤掉」时要给出打开开关的出口，与「搜索没命中」区分开。
- **`builtIn` 与 `defaultEnabled` 不能混用**：`builtIn` = 开机接线、卸掉就白屏、市场不给按钮；`defaultEnabled` = 构建期就带上的业务功能、默认装、**但必须能卸**（这就是热插拔）。两者都由 `installBuiltIns()` 启动；卡片徽标分别是「内置」与「默认启用」。给内核插件标 `defaultEnabled` 等于把不可卸的东西变成可卸的。
- `./shared`：插件清单、分类、授权和 Cordis Fiber 状态模型；UI 不在页面里重复定义状态码或分类文案。

## 本包自注册的内核插件（`exports['./di']`）

市场的**服务层**跟着本包走。宿主 `ui/src/` 里没有插件清单文件 ——
`virtual:cordis-plugins` 会为每个直接依赖包导入 `exports['./di']`：

| 插件 | 阶段 | 作用 |
| --- | --- | --- |
| `插件市场`（`PluginMarketCompiletimePlugin`） | `after-app` | 建 `PluginMarket` 服务 + 把 `getAll(CompiletimePlugin)` 的清单投影成市场卡片 |
| `页面基础组件`（`PageComponentsCompiletimePlugin`，id `host/page-components`） | `after-app` | 把 `installPageComponents` 包成可装卸的市场条目（**不能在 ui-kit 里做**：那会成 `ui-kit → plugin-market → ui-kit` 包级环） |
| `Vue 依赖注入桥接`（`VueDiCompiletimePlugin`） | `after-app` | `createVueDiPlugin(root.di)` 接进组件树 |
| `挂载应用`（`VueMountCompiletimePlugin`） | **`final`** | 全部 `after-app` 之后一次 `app.mount()` |
| `功能包插件`（`FeaturePluginsCompiletimePlugin`） | **`final`** | 装载直接依赖包自注册的 `./cordis-plugin`、`getAll(MarketPluginStarter)` 的 Starter，再 `installBuiltIns()`；`dependsOn: [挂载应用]` |

**装进 Vue 一律用 Cordis 原生 `inject: ['vue-app']`，不用 `dependsOn` 指向宿主的应用壳类**：
`App.vue` 属于宿主，包引用那个类会让「包 → 宿主」成为一条上行边，门禁直接判红。
（宿主的应用壳类现在是 `ui/src/router.ts` 的 `RouterCompiletimePlugin`，一个插件里连着做
`createApp` → `await createVuePlugin`（来自 `@zjarlin/cordis-ext/frontend/vue-app`）→ 绑 `host:router`。）

`功能包插件` 对 `virtual:cordis-plugins` 用**动态** `await import()` 取 `cordisPlugins` 数组：
模块的**副作用那一半**（逐包导入 `./di`）已经在组合根 `ui/src/main.ts` 的第一句静态 import 求值过，
这里只是拿缓存里的命名空间；写成顶层 import 会让本包的 DI 入口在没有 Vite 的场合一加载就失败。

`after-app` 阶段的 `pluginMarketRuntime` 创建市场并将同一实例绑定到容器。它只依赖 `di`；`final` 阶段的插件通过 Cordis 读市场，面板通过 `useService(PluginMarket)` 取同一市场。

`挂载应用` 必须是 `final`：`after-app` 里各能力包只建好了 `inject: ['vue-app']` 的子 fiber，
Cordis 要到当前微任务队列跑完才启动它们；`mount()` 抢在这些 `app.use()` 之前会装出一个
「插件没装上」的应用（Vue 报 `Need to install with app.use function`）。

## 生命周期

- 宿主先从 `@zjarlin/cordis-ext/frontend/vue-app` 装载 `vueAppPlugin`，把已有 `createApp(App)` 注册为 Cordis 服务。
- 其它 Vue `app.use()`、全局组件和业务初始化动作通过 `@zjarlin/cordis-ext/frontend/vue-app` 的 `createVuePlugin()` / `createVueEffectPlugin()` 作为 Cordis 插件装载。
- `@zjarlin/cordis-ext/frontend/vue-app` 的 `vueMountPlugin` 必须最后装载（本包 `./di` 的 `挂载应用` 用 `phase = 'final'` 表达，不靠 `dependsOn` 枚举）；它只负责一次 `app.mount()`。
- 业务作者只写 `@Single(MarketPluginStarter)` 类和 `apply(ctx)`，由包的 `./di` 导入。`MarketPluginStarter` 是 `./shared` 的抽象类 token；不能用裸 `@Single()` 代替，也不要另导出一个 Cordis 对象重复注册同一功能。见 [Starter 开发约定](README.md#写一个-starter)。
- 宿主发现步骤将 `getAll(MarketPluginStarter)` 的每个实例转成市场清单，与原生 Cordis 注册入口一起装载；完成后才调用 `installBuiltIns()`。注册和安装是两个不同的 Fiber，不得在发现时调用 starter 的 `apply(root)`。
- 插件安装由 `PluginMarket.install()` 创建子 Fiber，卸载必须 `await uninstall()`，依赖 Fiber 的 effect 自动回收。
- `PluginMarketRecord.runtimeState` 对齐 Cordis 4.1 `FiberState`，市场必须通过 `PLUGIN_RUNTIME_STATE_LABELS` 中文化显示，不得直接把 `PENDING`、`FAILED` 等英文状态暴露给用户。
- 市场页面按 `PluginCategory` 分组，集合渲染统一使用 `@zjarlin/ui-kit/components/high-level/card-matrix`；不要在市场页面再手写一套 grid 循环。

## 顶栏入口由壳接线（不在本包）

`PluginMarketLauncher` 是本包提供的组件，但**注册顶栏槽位的是壳**
（`@zjarlin/layout/di` 的 `PluginMarketHeaderCompiletimePlugin`，源码在
`layout/frontend/di.ts`）。本包**不** import `@zjarlin/layout`：依赖方向只能是
「壳认识市场，市场不认识壳」，反过来写就是 `feature-package-check` 里的
`plugin-market ↔ layout` 成环，而且「布局必须存在」会变成本包这个可独立挂载的包的隐藏前提。

壳那边用 `root.di.contribute(LayoutHeaderContribution, new …(this.id))` 接上
（贡献的 id 就用插件自己的 `this.id`，省略 `manifest.id` 时它等于 `manifest.name`，
别在 manifest 之外再起第二个名字）。`layout` 与原插件同包、`dependsOn` 写类引用；
`plugin-market` 由**本包** `./di` 的 `PluginMarketCompiletimePlugin` 在 `after-app` 里
同步建好（两段式，见下），所以壳那边同步读是确定的，不必枚举本包任何类。

入口只对 `super_admin` / `*:*:*` 可见：装卸插件改的是当前运行的 Fiber，属平台级操作。
侧栏「扩展 → 插件市场」页面仍按菜单授权展示，两条入口读同一份 `PluginMarket.records`。

## 约束

- 插件 token 使用稳定 `id`，插件运行时实现通过 Cordis `Plugin` 保存，不使用弱类型服务字符串向业务暴露。
- 远端插件只允许在宿主完成签名、权限和依赖校验后转成 `PluginMarketManifest`；本包不执行任意远端代码。
- 付费插件通过 `pricing` 声明商品，并通过 `load()` 延迟加载运行时；只有宿主注入的 `PluginEntitlementProvider.check()` 返回 `active` 后才允许执行插件代码。
- 前端授权状态不是安全边界。所有付费接口必须在后端按用户或租户 entitlement 重复校验；`purchaseUrl` 只负责打开购买流程，不等于授权。
- 商店页面只读市场服务，不维护路由或菜单副本；页面本身仍通过 `v-meta` 进入宿主的 `pageCatalog()`。

## 验证

本地可跑静态核对、下面这条类型检查与宿主的顶栏浏览器验收（依赖已在 `ui/node_modules`、`studio/node_modules`）；生产打包在 182 TeamCity 执行。建议验证：

```bash
cd studio/packages/common/infra-ui/plugin-market
pnpm typecheck
```

顶栏入口的浏览器证据在宿主侧（夹具用真实 `ShellHeader` + 真实容器的 `useAll`）：

```bash
cd ui
CHROME_EXECUTABLE=... npm run test:plugin-market-header:browser
```
