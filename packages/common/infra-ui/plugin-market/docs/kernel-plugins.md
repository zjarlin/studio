# 内核插件与验证

> 从包根 `AGENTS.md` 迁出：本包自注册的每个内核插件、它们替代的宿主接线，以及验证用例。

市场的**服务层**跟着本包走。宿主 `ui/src/` 里没有插件清单文件 ——
宿主真实注册模块（`ui/src/host/registrations.ts`） 会为每个直接依赖包导入 `exports['./di']`：

| 插件 | 阶段 | 作用 |
| --- | --- | --- |
| `插件市场`（`PluginMarketCompiletimePlugin`） | `after-app` | 建 `PluginMarket` 服务 + 把 `getAll(CompiletimePlugin)` 的清单投影成市场卡片 |
| `页面基础组件`（`PageComponentsCompiletimePlugin`，id `host/page-components`） | `after-app` | 把 `installPageComponents` 包成可装卸的市场条目（**不能在 ui-kit 里做**：那会成 `ui-kit → plugin-market → ui-kit` 包级环） |
| `Vue 依赖注入桥接`（`VueDiCompiletimePlugin`） | `after-app` | `createVueDiPlugin(root.di)` 接进组件树 |
| `挂载应用`（`VueMountCompiletimePlugin`） | **`final`** | 全部 `after-app` 之后一次 `app.mount()` |
| `功能包插件`（`FeaturePluginsCompiletimePlugin`） | **`final`** | 登记入口插件 `plugin-market/header-entry`，装载直接依赖包自注册的 `./cordis-plugin`、`getAll(MarketPluginStarter)` 的 Starter，再 `installBuiltIns()`；`dependsOn: [挂载应用]` |

**装进 Vue 一律用 Cordis 原生 `inject: ['vue-app']`，不用 `dependsOn` 指向宿主的应用壳类**：
`App.vue` 属于宿主，包引用那个类会让「包 → 宿主」成为一条上行边，门禁直接判红。
（宿主的应用壳类现在是 `ui/src/host/routing/index.ts` 的 `RouterCompiletimePlugin`，一个插件里连着做
`createApp` → `await createVuePlugin`（来自 `@zjarlin/cordis-ext/frontend/vue-app`）→ 绑 `host:router`。）

`功能包插件` 对 宿主真实注册模块（`ui/src/host/registrations.ts`） 用**动态** `await import()` 取 `cordisPlugins` 数组：
模块的**副作用那一半**（逐包导入 `./di`）已经在组合根 `ui/src/main.ts` 的第一句静态 import 求值过，
这里只是拿缓存里的命名空间；写成顶层 import 会让本包的 DI 入口在没有 Vite 的场合一加载就失败。

`after-app` 阶段的 `pluginMarketRuntime` 创建市场并将同一实例绑定到容器。它只依赖 `di`；`final` 阶段的插件通过 Cordis 读市场，面板通过 `useService(PluginMarket)` 取同一市场。

顶栏入口插件不再由布局包接线：`header-entry.ts` 自带清单与 `HeaderContribution` 贡献，槽位 token 在 `@zjarlin/ui-ports/host`。
市场图谱视图的纯函数 `buildPluginDependencyGraph` 住在 `shared/graph.ts`，只投影 `requires` / `optional`，不把 Cordis `inject` 当成插件依赖。

`挂载应用` 必须是 `final`：`after-app` 里各能力包只建好了 `inject: ['vue-app']` 的子 fiber，
Cordis 要到当前微任务队列跑完才启动它们；`mount()` 抢在这些 `app.use()` 之前会装出一个
「插件没装上」的应用（Vue 报 `Need to install with app.use function`）。

## 验证

本地可跑静态核对、下面这条类型检查与宿主的顶栏浏览器验收（依赖已在 `ui/node_modules`、`studio/node_modules`）；生产打包在 182 TeamCity 执行。建议验证：

```bash
cd studio/packages/common/infra-ui/plugin-market
bun run typecheck
```

顶栏入口的浏览器证据在宿主侧（夹具用真实 `ShellHeader` + 真实容器的 `useAll`）：

```bash
cd ui
CHROME_EXECUTABLE=... bun run test:plugin-market-header:browser
```
