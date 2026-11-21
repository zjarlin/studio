# plugin-market

`@zjarlin/plugin-market` 把 Cordis Fiber 生命周期接到 Vue 3 应用，并提供一个参考 VS Code 扩展商店的内置插件市场。

```ts
import { Context } from '@deepseek-ai/cordis'
import {
  createPluginMarketRegistration,
  pluginMarketRuntime,
  vueAppPlugin,
  vueMountPlugin,
} from '@zjarlin/plugin-market'

const root = new Context()
await root.plugin(vueAppPlugin, { app, mountTarget: '#app' })
await root.plugin(pluginMarketRuntime)
await root.plugin(createPluginMarketRegistration({
  id: 'vue-router',
  name: 'Vue Router',
  description: '路由运行时',
  builtIn: true,
  plugin: routerPlugin,
}))
await root.get('plugin-market').installBuiltIns()
await root.plugin(vueMountPlugin)
```

市场内部保存插件元数据和运行时状态；功能包用 `createPluginMarketRegistration()` 自注册静态清单，需要宿主运行时能力时用 `createInjectedPluginMarketRegistration()` 声明 `inject` 并在插件装载时生成清单。宿主调用 `installBuiltIns()` 启动内置项。`install()` / `uninstall()` 对应 Cordis 子 Fiber，卸载后由 Fiber 自动回收插件注册的服务、事件和布局坑位。市场记录同时暴露 Cordis Fiber 状态：`PENDING`、`LOADING`、`ACTIVE`、`FAILED`、`UNLOADING`、`DISPOSED`，前端统一显示为“等待依赖”“加载中”“运行中”等中文。插件清单的分类契约位于 `./shared`，市场页面按分类使用通用 `@zjarlin/ui-kit/components/CardMatrix` 集合矩阵渲染。页面入口在 `./pages`，宿主通过现有 `pageCatalog()` 自动发现。

## 付费插件

付费插件必须把授权边界放在后端。浏览器里的清单、按钮和 `PluginMarket` 状态都可以被用户修改，不能用它们保护真正的业务接口；后端每次调用付费能力都要校验当前用户或租户的 entitlement。

插件清单声明商品信息，并把运行时实现放入授权成功后才执行的 `load()`：

```ts
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'

export default createPluginMarketRegistration({
  id: 'acme/advanced-report',
  name: '高级报表',
  description: '提供高级报表和导出能力。',
  publisher: 'Acme',
  pricing: {
    type: 'paid',
    productId: 'advanced-report-pro',
    plan: 'professional',
    purchaseUrl: '/billing/plugins/advanced-report',
  },
  load: async () => {
    const module = await import('./advanced-report-plugin')
    return module.default
  },
})
```

宿主在启动市场时注入授权服务，市场只负责调用它：

```ts
const entitlementProvider = {
  async check({ pluginId, productId, plan }) {
    return request.get({
      url: '/plugin-entitlements/check',
      params: { pluginId, productId, plan },
    })
  },
  openPurchase(manifest) {
    window.open(manifest.pricing?.purchaseUrl, '_blank', 'noopener,noreferrer')
  },
}

await root.plugin(pluginMarketRuntime, { entitlementProvider })
```

`check()` 返回 `active` 后才会执行 `load()` 和 `ctx.plugin()`；返回 `missing` 或 `expired` 时，插件保持 `locked`，不会运行任何插件代码。授权接口异常会进入 `error`，用户可以重试。插件卸载仍然必须等待 `await market.uninstall(id)`，以确保 Fiber 的 effect 和布局注册已经回收。

`load()` 只是延迟加载和生命周期控制，不是源码保密机制；浏览器仍然可能下载或分析前端代码。需要保护的报表数据、导出权限和高级操作必须由后端接口再次校验授权。
