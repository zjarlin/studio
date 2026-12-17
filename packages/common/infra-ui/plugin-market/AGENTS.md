# plugin-market Agent 使用指南

> 本文件是常驻上下文，与 `studio/AGENTS.md` 共用同一份 32768 字节项目指令预算（超出从尾部静默截断）。
> 完整规则、逐文件清单与实测证据在 [`kernel-plugins.md`](docs/kernel-plugins.md)，按需打开；这里只留判据。

`@zjarlin/plugin-market` 是前端 Cordis 微内核的插件市场能力，负责内置插件清单、插件安装/卸载和商店页面；它不负责业务 API、后端权限或页面菜单的第二套注册。

## 公共入口

- `.`：`frontend/index.ts`，导出 `pluginMarketRuntime`、`createPluginMarketRegistration`、`createInjectedPluginMarketRegistration`、`PluginMarket` 与两个组件 `PluginMarketPanel` / `PluginMarketLauncher`。
- `./pages`：页面目录入口，供宿主 `pageCatalog()` 收集插件市场页面。
- `./frontend/components/PluginMarketPanel.vue`：VS Code 风格的插件市场面板；`embedded` 形态供抽屉复用（不写路由 query、不重复标题行）。
- `./frontend/components/PluginMarketLauncher.vue`：顶栏入口按钮 + **居中模态**抽屉；由本包自己的入口插件（`./frontend/header-entry.ts`）通过中性端口 `HeaderContribution`（`@zjarlin/ui-ports/host`）贡献。抽屉不是贴右上的侧边栏——市场是「看完再决定」的浏览型面板，居中 + 遮罩才对得上模态语义。
- `./frontend/components/PluginDependencyGraph.vue`：插件依赖知识图谱视图；实线表示 `requires`，虚线表示 `optional`，只处理插件依赖，不把 Cordis `inject` 当插件边。
- **默认隐藏的是内核接线，不是业务功能**：默认视图按**分类**过滤，判定只有 `isKernelPluginCategory()` 一处（`./shared`），`KERNEL_PLUGIN_CATEGORIES = ['platform','layout','developer']`。面板变量名 `showBuiltIn` 是历史遗留，语义是「显示内核条目」；开关默认关、不持久化。**禁止**改回按 `builtIn` 过滤 —— 那会把 `business` 类的内置功能（物联网产品与设备、装配页签）一起藏掉，用户只会以为功能没装（已发生过）。空态在「全部被内核过滤掉」时要给出打开开关的出口，与「搜索没命中」区分开。
- **`builtIn` 与 `defaultEnabled` 不能混用**：`builtIn` = 开机接线、卸掉就白屏、市场不给按钮；`defaultEnabled` = 构建期就带上的业务功能、默认装、**但必须能卸**（这就是热插拔）。两者都由 `installBuiltIns()` 启动；卡片徽标分别是「内置」与「默认启用」。给内核插件标 `defaultEnabled` 等于把不可卸的东西变成可卸的；唯一例外是市场入口本身（`plugin-market/header-entry`），它只贡献右上角图标，卸载不影响市场页面与其它接线。
- **卡片右侧是「三个动作」而不是一个开关**：可卸的已安装条目画**红色「卸载」**，未安装画主色「安装」（失败时「重试」），内置/宿主管理画灰色虚线「内置」（真 `disabled`）。不要再退回「一个按钮换文案」——灰色的「已安装」既看不出能点、也看不出点下去会卸载（用户原话：「插件已安装的要显式卸载按钮(红色)」）。判据只有 `pluginActions.ts` 的 `isLockedPlugin()`（= `manifest.builtIn`）一处，卡片与图谱共用 `pluginActionOf()`，改判据别在模板里另写一份。
- **卸载要同时从菜单里消失，靠清单的 `pages`**：可卸条目声明自己拥有哪些页面（值 = `v-meta` 采集出的 `component`，如 `iot/assets/index`）。市场维护「页面 → 条目」归属表，把「归属条目不是 `installed`」的页面投影成 `hiddenPageComponents()`，经 `HOST_PLUGIN_MENUS` 端口给 `@ui-kit` 的 `host/plugin-menus`；宿主 `router.ts` 把它喂给 `planMenuRoutes()` 的 `uninstalledComponents`，命中的行**连路由都不生成**（侧栏没有 + 直链 404）。装回来时派发 `MENUS_CHANGED_EVENT` 重装配。`builtIn` / `hostManaged` 的页面**永不隐藏**（把「首页加载失败」放大成「整站没首页」更糟）。`ui-kit` 在市场的**下游**，所以只能走端口，不能让 ui-kit import 市场。
- `./shared`：插件清单、分类、授权和 Cordis Fiber 状态模型；UI 不在页面里重复定义状态码或分类文案。
  其中 `PluginRegistryPort` 是可选的持久化端口：市场启动先读回已安装条目，**用户**装卸成功后写回
  `EntryChange`。没有绑定端口时保持纯内存行为；端口实现由系统功能包提供，市场不能直接依赖数据库。

### 持久化契约（三条，违反任一条都会在真实浏览器里看得到）

1. **登录前不读写注册表**，靠 `PluginRegistryGate`（`./shared`）。注册表落在 `/system/runtime-plugin`，
   只允许超管；而市场的装配发生在**登录页**，那时本来就没有会话。没有这道门时启动会打一次 GET
   加 15 次 PUT，登录页刷出 16 条「未登录或令牌已失效」——在登录页报「令牌失效」本身就是错的诊断。
   闸门由宿主适配层回答（`appConfig.dataMode === 'demo' || hasSession()`，见 `frontend/di.ts`），
   市场不认识 `system-auth`（那会成一条新的包边）。闸门关着时的持久化动作进 `pendingPersist`，
   打开后**先重放再读回**（顺序不能反：读回会装出条目，再被登录前的旧快照写回去）。
2. **启动与读回一律不写库**（`quietDepth`）。`installBuiltIns()` 每次启动都按代码清单重来，
   `restorePersisted()` 是单向读回 —— 它们的安装都不是用户动作。让它们写库有两个真实后果：
   登录瞬间闸门刚开、库里真正的值还没读回，写进去的是构建期默认 `config`（把用户改过的配置清空）；
   读回时 `install()` 按注册顺序重算 `sort`，把用户在面板里排过的顺序顶掉。
3. **卸载写 `enabled: false`，不是删行**。删行会让启动判据（「库里没有这一行 = 用户没关过」）
   把 `defaultEnabled` 插件又装回来 —— 实测「卸载 → 刷新 → 它自己开着」，热插拔变成装饰。
   反过来，`install()` 要清掉 `disabledPersisted` 里的记号，否则「装回来 → 刷新 → 又变回关着」。
   双向都有用例守着：`ui/test/market-starter.test.ts` 的「defaultEnabled 的开关是双向持久的」。

## 本包自注册的内核插件（`exports['./di']`）

本包 `./di` 里登记了若干内核插件（插件市场 / 页面基础组件 / Vue DI 桥接 / 挂载 / 功能包装载），
它们全部替代了原先散在宿主 `ui/` 的接线。逐个插件与替代的宿主接线见
[`docs/kernel-plugins.md`](docs/kernel-plugins.md)。

## 生命周期

- 宿主先从 `@zjarlin/cordis-ext/frontend/vue-app` 装载 `vueAppPlugin`，把已有 `createApp(App)` 注册为 Cordis 服务。
- 其它 Vue `app.use()`、全局组件和业务初始化动作通过 `@zjarlin/cordis-ext/frontend/vue-app` 的 `createVuePlugin()` / `createVueEffectPlugin()` 作为 Cordis 插件装载。
- `@zjarlin/cordis-ext/frontend/vue-app` 的 `vueMountPlugin` 必须最后装载（本包 `./di` 的 `挂载应用` 用 `phase = 'final'` 表达，不靠 `dependsOn` 枚举）；它只负责一次 `app.mount()`。
- 业务作者只写 `@Single(MarketPluginStarter)` 类和 `apply(ctx)`，由包的 `./di` 导入。`MarketPluginStarter` 是 `./shared` 的抽象类 token；不能用裸 `@Single()` 代替，也不要另导出一个 Cordis 对象重复注册同一功能。见 [Starter 开发约定](README.md#写一个-starter)。
- 宿主发现步骤将 `getAll(MarketPluginStarter)` 的每个实例转成市场清单，与原生 Cordis 注册入口一起装载；完成后才调用 `installBuiltIns()`。注册和安装是两个不同的 Fiber，不得在发现时调用 starter 的 `apply(root)`。
- 插件安装由 `PluginMarket.install()` 创建**一条 `@zjarlin/plugin-loader` 条目**
  （`createPluginEntry`，内部是 outer/inner 双 Fiber），卸载必须 `await uninstall()`，依赖 Fiber 的 effect 自动回收。
  **不要**改回 `this.ctx.plugin(plugin, config)` + `await fiber`：旧写法在 `await` **之前**就把 Fiber 塞进表，
  于是插件自己在 `apply()` 里抛错之后，第二次 `install()` 在第一行就 no-op —— 按钮从「重试」点成「已安装」，
  而实现一次都没跑起来（探针实测 `attempts` 停在 1）。失败状态现在是 `createPluginEntry` 的 `phase: 'failed'`，
  `install()` 再次调用会走 `retry()`，不需要先 `uninstall()`。
- **`manifest.inject` 是装载动作的依赖门**，不是插件对象 `inject` 的副本。只写后者时，依赖消失再回来只会让内层
  Fiber 重建，**装载动作不会重跑**，`load()` 一辈子只执行一次（探针：`loads = 1` 而 `apply` 跑了两次）。
  `marketStarterManifest()` 会把 `MarketPluginStarter.inject` **合并**（去重）到这个字段上，业务作者不用写两遍。
  **合并不是覆盖**：`manifest` 的形状 `Omit<PluginMarketManifest, "plugin" | "load">` 里本来就有 `inject`，
  所以 `readonly manifest = { …, inject: ['a'] }` 合法；写成 `inject: starter.inject` 会让实例上那个
  （默认 `[]`）静默盖掉它 —— 类型不报错，装载动作永远不等依赖。`
  ui/test/market-starter.test.ts` 的「两处都写不会互相覆盖」钉住这条。
- 状态与错误**只有一个写入口**：`observeEntry()`。市场不再订阅插件 Fiber 推运行态（那会让两条通道写同一份记录，
  「谁最后写谁生效」变成一场竞态）。`pluginRuntimeStateOf(fiber)` 只剩注册插件自己在用。
- `PluginMarketRecord.runtimeState` 对齐 Cordis 4.1 `FiberState`，市场必须通过 `PLUGIN_RUNTIME_STATE_LABELS` 中文化显示，不得直接把 `PENDING`、`FAILED` 等英文状态暴露给用户。
- 市场页面按 `PluginCategory` 分组，集合渲染统一使用 `@zjarlin/ui-kit/components/high-level/card-matrix`；不要在市场页面再手写一套 grid 循环。

## 顶栏入口本身也是可卸插件

`frontend/header-entry.ts` 声明清单 `plugin-market/header-entry`，由本包 `./di` 的
`FeaturePluginsCompiletimePlugin` 在装载阶段登记；`defaultEnabled: true`、`builtIn: false`，
所以启动时自动安装、市场里可以卸载，卸载后 `PluginMarketLauncher` 随它的 Fiber 一起消失。

顶栏槽位 token 在 `@zjarlin/ui-ports/host` 的 `HeaderContribution`（壳也消费同一 token）。
本包**不** import `@zjarlin/layout`，所以市场入口向底座贡献图标不会形成
`layout ↔ plugin-market` 包级环，也不要求壳认识具体市场组件。

入口只对 `super_admin` / `*:*:*` 可见：装卸插件改的是当前运行的 Fiber，属平台级操作。
侧栏「扩展 → 插件市场」页面仍按菜单授权展示，两条入口读同一份 `PluginMarket.records`。

## 约束

- 插件 token 使用稳定 `id`，插件运行时实现通过 Cordis `Plugin` 保存，不使用弱类型服务字符串向业务暴露。
- 远端插件只允许在宿主完成签名、权限和依赖校验后转成 `PluginMarketManifest`；本包不执行任意远端代码。
- 付费插件通过 `pricing` 声明商品，并通过 `load()` 延迟加载运行时；只有宿主注入的 `PluginEntitlementProvider.check()` 返回 `active` 后才允许执行插件代码。
- 前端授权状态不是安全边界。所有付费接口必须在后端按用户或租户 entitlement 重复校验；`purchaseUrl` 只负责打开购买流程，不等于授权。
- 商店页面只读市场服务，不维护路由或菜单副本；页面本身仍通过 `v-meta` 进入宿主的 `pageCatalog()`。

## 验证

验证用例与判据见 [`docs/kernel-plugins.md`](docs/kernel-plugins.md) 的「验证」一节。
