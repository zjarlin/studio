# plugin-market Agent 使用指南

`@zjarlin/plugin-market` 是前端 Cordis 微内核的插件市场能力，负责 Vue 应用生命周期桥接、内置插件清单、插件安装/卸载和商店页面；它不负责业务 API、后端权限或页面菜单的第二套注册。

## 公共入口

- `.`：`frontend/index.ts`，导出 `vueAppPlugin`、`createVuePlugin`、`createVueEffectPlugin`、`vueMountPlugin`、`pluginMarketRuntime`、`createPluginMarketRegistration`、`createInjectedPluginMarketRegistration`、`PluginMarket` 和 `PLUGIN_MARKET_KEY`。
- `./pages`：页面目录入口，供宿主 `pageCatalog()` 收集插件市场页面。
- `./frontend/components/PluginMarketPanel.vue`：VS Code 风格的插件市场面板。
- `./shared`：插件清单、分类、授权和 Cordis Fiber 状态模型；UI 不在页面里重复定义状态码或分类文案。

## 生命周期

- 宿主先装载 `vueAppPlugin`，把已有 `createApp(App)` 注册为 Cordis 服务。
- 其它 Vue `app.use()`、`app.provide()`、全局组件和业务初始化动作通过 `createVuePlugin()` / `createVueEffectPlugin()` 作为 Cordis 插件装载。
- `vueMountPlugin` 必须最后装载；它只负责一次 `app.mount()`。
- 宿主或功能包用 `createPluginMarketRegistration(manifest)` 注册静态清单；需要运行时依赖时用 `createInjectedPluginMarketRegistration()` 声明 `inject` 后生成清单。发现器装载完所有注册 Fiber 后调用 `installBuiltIns()`，内置插件按注册顺序启动。
- 插件安装由 `PluginMarket.install()` 创建子 Fiber，卸载必须 `await uninstall()`，依赖 Fiber 的 effect 自动回收。
- `PluginMarketRecord.runtimeState` 对齐 Cordis 4.1 `FiberState`，市场必须通过 `PLUGIN_RUNTIME_STATE_LABELS` 中文化显示，不得直接把 `PENDING`、`FAILED` 等英文状态暴露给用户。
- 市场页面按 `PluginCategory` 分组，集合渲染统一使用 `@zjarlin/ui-kit/components/CardMatrix`；不要在市场页面再手写一套 grid 循环。

## 约束

- 插件 token 使用稳定 `id`，插件运行时实现通过 Cordis `Plugin` 保存，不使用弱类型服务字符串向业务暴露。
- 远端插件只允许在宿主完成签名、权限和依赖校验后转成 `PluginMarketManifest`；本包不执行任意远端代码。
- 付费插件通过 `pricing` 声明商品，并通过 `load()` 延迟加载运行时；只有宿主注入的 `PluginEntitlementProvider.check()` 返回 `active` 后才允许执行插件代码。
- 前端授权状态不是安全边界。所有付费接口必须在后端按用户或租户 entitlement 重复校验；`purchaseUrl` 只负责打开购买流程，不等于授权。
- 商店页面只读市场服务，不维护路由或菜单副本；页面本身仍通过 `v-meta` 进入宿主的 `pageCatalog()`。

## 验证

本机只做静态核对；类型、测试和构建在 182 TeamCity 执行。建议验证：

```bash
cd studio/packages/common/plugin-market
pnpm typecheck
```
