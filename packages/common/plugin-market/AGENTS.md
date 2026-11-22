# plugin-market Agent 使用指南

`@zjarlin/plugin-market` 是前端 Cordis 微内核的插件市场能力，负责 Vue 应用生命周期桥接、内置插件清单、插件安装/卸载和商店页面；它不负责业务 API、后端权限或页面菜单的第二套注册。

## 公共入口

- `.`：`frontend/index.ts`，导出 `vueAppPlugin`、`createVuePlugin`、`createVueEffectPlugin`、`vueMountPlugin`、`pluginMarketRuntime`、`createPluginMarketRegistration`、`createInjectedPluginMarketRegistration`、`PluginMarket`、`PLUGIN_MARKET_KEY` 与两个组件 `PluginMarketPanel` / `PluginMarketLauncher`。
- `./pages`：页面目录入口，供宿主 `pageCatalog()` 收集插件市场页面。
- `./frontend/components/PluginMarketPanel.vue`：VS Code 风格的插件市场面板；`embedded` 形态供抽屉复用（不写路由 query、不重复标题行）。
- `./frontend/components/PluginMarketLauncher.vue`：顶栏入口按钮 + **居中模态**抽屉；宿主把它注册进 `LAYOUT_HEADER_SLOT`。抽屉不是贴右上的侧边栏——市场是「看完再决定」的浏览型面板，居中 + 遮罩才对得上模态语义。
- **默认隐藏的是内核接线，不是业务功能**：默认视图按**分类**过滤，判定只有 `isKernelPluginCategory()` 一处（`./shared`），`KERNEL_PLUGIN_CATEGORIES = ['platform','layout','developer']`。面板变量名 `showBuiltIn` 是历史遗留，语义是「显示内核条目」；开关默认关、不持久化。**禁止**改回按 `builtIn` 过滤 —— 那会把 `business` 类的内置功能（物联网产品与设备、装配页签）一起藏掉，用户只会以为功能没装（已发生过）。空态在「全部被内核过滤掉」时要给出打开开关的出口，与「搜索没命中」区分开。
- **`builtIn` 与 `defaultEnabled` 不能混用**：`builtIn` = 开机接线、卸掉就白屏、市场不给按钮；`defaultEnabled` = 构建期就带上的业务功能、默认装、**但必须能卸**（这就是热插拔）。两者都由 `installBuiltIns()` 启动；卡片徽标分别是「内置」与「默认启用」。给内核插件标 `defaultEnabled` 等于把不可卸的东西变成可卸的。
- `./shared`：插件清单、分类、授权和 Cordis Fiber 状态模型；UI 不在页面里重复定义状态码或分类文案。

## 生命周期

- 宿主先装载 `vueAppPlugin`，把已有 `createApp(App)` 注册为 Cordis 服务。
- 其它 Vue `app.use()`、`app.provide()`、全局组件和业务初始化动作通过 `createVuePlugin()` / `createVueEffectPlugin()` 作为 Cordis 插件装载。
- `vueMountPlugin` 必须最后装载；它只负责一次 `app.mount()`。
- 业务作者只写 `@Single(MarketPluginStarter)` 类和 `apply(ctx)`，由包的 `./di` 导入。`MarketPluginStarter` 是 `./shared` 的抽象类 token；不能用裸 `@Single()` 代替，也不要另导出一个 Cordis 对象重复注册同一功能。见 [Starter 开发约定](README.md#写一个-starter)。
- 宿主发现步骤将 `getAll(MarketPluginStarter)` 的每个实例转成市场清单，与原生 Cordis 注册入口一起装载；完成后才调用 `installBuiltIns()`。注册和安装是两个不同的 Fiber，不得在发现时调用 starter 的 `apply(root)`。
- 插件安装由 `PluginMarket.install()` 创建子 Fiber，卸载必须 `await uninstall()`，依赖 Fiber 的 effect 自动回收。
- `PluginMarketRecord.runtimeState` 对齐 Cordis 4.1 `FiberState`，市场必须通过 `PLUGIN_RUNTIME_STATE_LABELS` 中文化显示，不得直接把 `PENDING`、`FAILED` 等英文状态暴露给用户。
- 市场页面按 `PluginCategory` 分组，集合渲染统一使用 `@zjarlin/ui-kit/components/CardMatrix`；不要在市场页面再手写一套 grid 循环。

## 顶栏入口由宿主接线

`PluginMarketLauncher` 是本包提供的组件，但**注册顶栏槽位的是宿主**（`ui/src/cordis-plugins/plugin-market-header.ts` 的 `PluginMarketHeaderCompiletimePlugin`）。
本包不 import `@zjarlin/layout`：市场包与布局包互相引用会在 `feature-package-check` 里变成包级成环，
而且「布局必须存在」会变成市场包的隐藏前提（独立挂载与测试都用不上）。宿主侧用
`root.get('layout')!.register(LAYOUT_HEADER_SLOT, { id: this.id, order: 120 })` 接上（槽位条目的 id 就用插件自己的 `this.id`，省略 `manifest.id` 时它等于 `manifest.name`，别在 manifest 之外再起第二个名字），
`dependsOn: [LayoutRuntimeCompiletimePlugin, PluginMarketCompiletimePlugin]` 保证两个服务都就绪后才 `apply`。
入口的浏览器证据在宿主 `ui/scripts/verify-plugin-market-header.mjs`（`npm run test:plugin-market-header:browser`）：
几何、抽屉、Esc、URL 隔离与「普通角色看不到」都在那里断言，包内不重复一份夹具。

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
cd studio/packages/common/plugin-market
pnpm typecheck
```

顶栏入口的浏览器证据在宿主侧（夹具用真实 `ShellHeader` + 真实 `LayoutRegistry`）：

```bash
cd ui
CHROME_EXECUTABLE=... npm run test:plugin-market-header:browser
```
