# plugin-market

`@zjarlin/plugin-market` 把 Cordis Fiber 生命周期接到 Vue 3 应用，并提供一个参考 VS Code 扩展商店的内置插件市场。

## 两个入口：侧栏页面与右上角按钮

市场只有一份状态（`PluginMarket.records`），两个入口都读它：

| 入口 | 归属 | 形态 |
| --- | --- | --- |
| 侧栏「扩展 → 插件市场」 | 本包的 `./pages`（`market/index.vue`） | 整页，筛选状态写进 URL query，可分享 |
| 顶栏右上角图标 | 本包的 `PluginMarketLauncher`，由**宿主**注册进 `LAYOUT_HEADER_SLOT` | **居中**模态抽屉，内嵌 `PluginMarketPanel embedded`，筛选状态只留在组件内 |

接线在宿主 `ui/src/cordis-plugins/plugin-market-header.ts`（类 `PluginMarketHeaderCompiletimePlugin`），不在本包：

```ts
// ui/src/cordis-plugins/plugin-market-header.ts（宿主）
@Single(CompiletimePlugin)
export class PluginMarketHeaderCompiletimePlugin extends CompiletimePlugin {
  override readonly dependsOn = [LayoutRuntimeCompiletimePlugin, PluginMarketCompiletimePlugin]

  override apply(root: Context): void {
    root.get('layout')!.register(LAYOUT_HEADER_SLOT, {
      // 槽位条目沿用插件自己的身份，manifest 之外不再起一个名字。
      id: this.id,
      component: PluginMarketLauncher,
      order: 120,
      className: 'header-plugin-market'
    })
  }
}
```

本包**不** import `@zjarlin/layout`：两边互相引用会形成 `plugin-market ↔ layout` 的包级环，
`feature-package-check` 会直接判红；而且「布局必须存在」不该成为一个可独立挂载的包的隐藏前提。

顶栏按钮只对 `super_admin` / `*:*:*` 可见（装卸插件会改当前运行的 Fiber，属平台级操作）。
普通角色仍可从侧栏页面查看插件清单，能否进入由菜单授权决定。

浏览器证据在宿主：`cd ui && npm run test:plugin-market-header:browser`。夹具不重画顶栏，
用的是真实 `ShellHeader` 与真实 `LayoutRegistry`，所以「按钮出现 → 排序 → 渲染」任一段断掉都会红。

## 默认隐藏的是内核接线，不是业务功能

市场的默认视图是**「这个应用有哪些功能」**，不是「宿主开机用了哪些零件」。
分界线是**分类**（`KERNEL_PLUGIN_CATEGORIES = ['platform','layout','developer']`），
不是 `builtIn`：

| 分类 | 举例 | 默认 | 为什么 |
| --- | --- | --- | --- |
| `platform` | Cordis/Vue 运行时、路由、请求端口 | 隐藏 | 卸掉就是白屏，装卸与授权都无意义 |
| `layout` | 顶栏/侧栏扩展点 | 隐藏 | 同上，且是宿主的结构前提 |
| `developer` | 排查工具 | 隐藏 | 不是给最终用户看的 |
| `system` / `business` / `integration` | 产品与设备、装配页签、数据库设置 | **显示** | 用户找不到它们只会以为功能没装 |

`builtIn` 只回答「构建期装没装」，**不**回答「它是不是功能」——用 `builtIn` 当隐藏条件，
会把「物联网产品与设备」这类真正的业务功能一起藏掉（真实事故：市场里找不到它）。
所以判定统一走 `isKernelPluginCategory(manifest.category)`（在 `./shared`，面板、空态、
文档共用同一份），面板里的 `showBuiltIn` 只是变量名沿用历史，语义是「显示内核条目」。

- 工具栏的「显示内核条目」开关**默认关**，且不写进持久化偏好 —— 这是一次
  「翻看一下」的临时动作，不是长期设置。整页形态下它进 URL（`?builtin=1`），
  与其它筛选一样可分享；抽屉形态不碰地址栏。
- 空态分两种：开关关着且剩下的**全是**内核项时，给出「显示内核条目」的出口；
  其余情况仍然是「没有匹配的插件」。两者共用同一份筛选判定（`recordsMatchingFilters`），
  不各写一套条件。

## `builtIn` 与 `defaultEnabled`：能不能卸，和默认开不开

两个字段说的是不同的两件事，别合并：

| 字段 | 含义 | 市场里能装卸吗 | 启动时装吗 |
| --- | --- | --- | --- |
| `builtIn: true` | 宿主开机接线（Vue、路由、端口绑定） | **不能**，按钮显示「内置」 | 装（`installBuiltIns()`） |
| `defaultEnabled: true` | 构建期就带上的**业务功能** | **能**，按钮是正常的安装/卸载 | 装（`installBuiltIns()`） |
| 都不写 | 用户主动安装的功能 | 能 | 不装 |

`defaultEnabled` 存在的理由是「热插拔」：业务功能应该默认开着（不该让用户开箱后
先去点一次安装），但它卸掉之后应用仍然可用，所以必须留一个卸载按钮。
把它错标成 `builtIn`，入口会永久锁死在「内置」上、用户再也关不掉；
反过来给内核插件标 `defaultEnabled`，就是把「卸掉就白屏」的东西变成可卸的。

条目卡片的徽标也跟着分开：`builtIn` 显示「内置」（实心主色，表示不可动），
`defaultEnabled` 显示「默认启用」（虚线中性色，表示构建期就开着、但你能关）。

## 写一个 Starter

业务作者只写一个 `@Single(MarketPluginStarter)` 类。`manifest` 描述市场条目，`inject` 声明需要等候的 Cordis 服务，`apply(ctx)` 编写安装动作；普通服务依赖仍可用 `@inject(契约类)` 做构造函数注入。可直接参照[右上角按钮的最小示例](../layout/README.md#给右上角加一个组件)或[数据库设置的实际实现](../../biz/database-settings/frontend/starter.ts)。

1. 功能包把类放在或导出自 `package.json` 的 `exports["./di"]`，宿主直接依赖这个包。发现器导入模块时装饰器才生效，不会扫描磁盘。无需修改 `main.ts`，也不要为同一个 starter 再导出 `./cordis-plugin` 或 `./layout-plugin`。
2. `main.ts` 批量应用宿主的 `CompiletimePlugin`。其中的市场发现步骤用 `root.di.getAll(MarketPluginStarter)` 收集功能，统一转换为 Cordis 注册插件。此时只有清单，构造函数不得操作 UI、请求接口或注册监听器。
3. `builtIn: true` 或 `defaultEnabled: true` 都会在 `installBuiltIns()` 时安装；两者的区别只在市场里能不能卸（见上一节）。都不写则在用户点击安装时启动。Cordis 等 `inject` 声明的服务就绪后才执行 `apply(ctx)`。用这个 `ctx` 注册插槽和 effect，不用 `root`。等待 `uninstall()` 或宿主释放对应 Fiber 后，注册随之移除。

只需要在宿主启动期间执行，而不需要市场条目的类用 `@Single(CompiletimePlugin)`，不走市场安装流程。
这类插件把 `id` / `name` / `description` / `category` 直接写在自己类的 `manifest` 上（`CompiletimePlugin`
的抽象字段），市场通过 `getAll(CompiletimePlugin)` 拿到的就是这份清单，由 `PluginMarket.registerHost()`
投影成 `hostManaged` 记录：卡片可见、不可装卸、不建 Fiber。**禁止**再为它们写一份 `definitions/*.ts`
之类的清单文件，或在 `providers.ts` 里重复描述同一个插件。`createPluginMarketRegistration` / `createInjectedPluginMarketRegistration` 是装配层和原生 Cordis 入口的 API，不是业务作者的模板。运行时下载的插件也不靠启动期的 `@Single` 重新发现，须走市场的 `load()` 和宿主校验。

## 付费插件

付费插件必须把授权边界放在后端。浏览器里的清单、按钮和 `PluginMarket` 状态都可以被用户修改，不能用它们保护真正的业务接口；后端每次调用付费能力都要校验当前用户或租户的 entitlement。

类本身只放商品信息和加载入口，付费实现放到 `apply` 内动态导入。市场桥接在授权通过后才调用清单的 `load()` 并创建业务 Fiber：

```ts
import { Single } from '@zjarlin/cordis-ext/frontend'
import { MarketPluginStarter, type PluginContext } from '@zjarlin/plugin-market/shared'

@Single(MarketPluginStarter)
export class AdvancedReportStarter extends MarketPluginStarter {
  readonly manifest = {
    id: 'example/advanced-report', name: '高级报表', description: '提供高级报表和导出能力。',
    pricing: { type: 'paid', productId: 'advanced-report-pro', plan: 'professional', purchaseUrl: '/billing/plugins/advanced-report' },
  } as const

  async apply(ctx: PluginContext): Promise<void> {
    const { registerReports } = await import('./advanced-report')
    await registerReports(ctx)
  }
}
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

`check()` 返回 `active` 后才会执行 `load()` 和 `ctx.plugin()`；返回 `missing` 或 `expired` 时，插件保持 `locked`，不执行 `apply`，也不导入付费实现。授权接口异常会进入 `error`，用户可以重试。插件卸载仍然必须等待 `await market.uninstall(id)`，以确保 Fiber 的 effect 和布局注册已经回收。

`load()` 只是延迟加载和生命周期控制，不是源码保密机制；浏览器仍然可能下载或分析前端代码。需要保护的报表数据、导出权限和高级操作必须由后端接口再次校验授权。
