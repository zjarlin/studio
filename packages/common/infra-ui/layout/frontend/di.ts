// `@zjarlin/layout` 的内核插件：**壳自己的接线全部住在这里**。
//
// 五个插件都只碰「壳」这一层的东西，没有一件是某个应用独有的：
//
// | 插件 | 做什么 | 以前在哪 |
// | --- | --- | --- |
// | 布局运行时 | 发布 `ctx.page` 页面查询接缝 | 本文件 |
// | 布局扩展 | 直接把依赖包导出的 `./layout-plugin` 投影成市场条目 | 宿主 `cordis-plugins/layout.ts`（已删除） |
// | 插件市场入口 | 把市场的 `PluginMarketLauncher` 贡献进 `LayoutHeaderContribution` | 宿主 `cordis-plugins/plugin-market-header.ts`（已删除） |
// | 主题切换 | 把顶栏的深色/浅色按钮贡献进同一个槽位 | `ShellHeader.vue` 模板里写死的按钮 |
// | 菜单搜索 | 把菜单搜索按钮（`Ctrl/Cmd+K`）贡献进同一个槽位 | `MenuSearch` 组件存在但从未挂载（端点点了没反应） |
//
// Vant 不再由本包注册（以前也是本文件的一个 `CompiletimePlugin`）：那是「主包替业务包装
// 依赖」，桌面宿主也被迫挂上整套移动组件库。现在归消费它的页面包（`my-page-ui/di`），
// 与 ui-kit 的 `ElementPlusCompiletimePlugin` 同一原则；壳的移动组件都带
// `resolveComponent` 探测，Vant 缺席时优雅降级。
//
// 依赖方向只有一条：**壳认识市场，市场不认识壳**。`@zjarlin/plugin-market` 是本包的
// peer（见 `package.json`），反过来（市场 import `LayoutHeaderContribution`）会在
// `feature-package-check` 里变成 `layout ↔ plugin-market` 的成环 —— 所以「市场按钮长在顶栏上」
// 这句话只能由壳来说，市场那边一行都不用加。
//
// 宿主侧只剩一句副作用 `import '@zjarlin/layout/di'`（或由 宿主真实注册模块（`ui/src/host/registrations.ts`） 自动导入）；
// 换一个管理后台宿主，这五个插件跟着包走，不用再抄一遍。
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { createPluginMarketRegistration, PluginMarketLauncher } from '@zjarlin/plugin-market'
import { HOST_LAYOUT_PLUGINS } from '../shared/index.ts'
import { createVuePlugin } from '@zjarlin/cordis-ext/frontend/vue-app'
import { PluginMarketCompiletimePlugin } from '@zjarlin/plugin-market/di'
import { pageRuntime } from './page/page-runtime.ts'
import { LayoutHeaderContribution, SettingsTabContribution } from './shell/extensions.ts'
import { MenuSearchHeaderContribution } from './shell/menu-search-header.ts'
import { SETTINGS_TAB_CONTRIBUTIONS } from './shell/settings-tabs.ts'
import { ThemeToggleHeaderContribution } from './shell/theme-header.ts'

/**
 * 页面查询接缝。
 *
 * 布局扩展点不再需要运行时服务：token 就是容器里的多绑定，注册由
 * `ctx.di.contribute()` / `@Single` 完成，消费由 `useAll()` 完成。这个插件现在只做
 * `ctx.page`（`Page` 的 `getAll` 视图，见 `page-runtime.ts`）。
 */
@Single(CompiletimePlugin)
export class LayoutRuntimeCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '布局运行时',
    description: '提供页面查询接缝（`ctx.page`）。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const

  override async apply(root: Context): Promise<void> {
    await root.plugin(pageRuntime)
  }
}

/**
 * 布局扩展条目：把宿主真实注册模块交来的 `./layout-plugin` 装载成市场条目。
 *
 * 清单由宿主的 `ui/src/host/registrations.ts` 显式 import 并绑定到
 * {@link HOST_LAYOUT_PLUGINS} —— 本包不扫描 `package.json`，也不认识任何具体功能包。
 * 新增或删除一个布局扩展，变更点就是宿主注册模块里那一条真实 import。
 *
 * 容器里没有这个 token 时按空清单处理：单测 / SSR / 别的构建器只 import 四个能力包的
 * `./di` 时也要能解析插件顺序，不能因为缺少宿主数据就抛错。真实宿主的绑定发生在
 * `applyCompiletimePlugins()` 之前（见 `ui/src/quickstart/application.ts`）。
 *
 * 每条清单的 owner 是它自己的 `./layout-plugin` Fiber，市场因此可以单独装卸；
 * 宿主只负责登记与转换，不列举任何具体功能包。
 */
@Single(CompiletimePlugin)
export class LayoutContributionsCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '布局扩展',
    description: '装载直接依赖包提供的布局插槽与设置页签。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const
  // 下面 `await root.plugin(createPluginMarketRegistration(...))` 等的是一个
  // `inject: ['plugin-market']` 的 Fiber：市场服务缺席时它会一直等到卸载，`await` 就变成死等。
  // 写成同包外的类引用（`plugin-market/di` 的插件），缺包时是「缺少依赖」的响亮报错，不是挂起。
  override readonly dependsOn = [PluginMarketCompiletimePlugin]

  override async apply(root: Context): Promise<void> {
    const layoutPlugins = root.di.get(HOST_LAYOUT_PLUGINS, { optional: true }) ?? []
    for (const layoutPlugin of layoutPlugins) {
      const name = layoutPlugin.name ?? 'contribution'
      await root.plugin(
        createPluginMarketRegistration({
          id: `layout/${name}`,
          name,
          description: '为应用壳提供可卸载的布局扩展。',
          category: 'layout',
          publisher: '内置平台',
          builtIn: true,
          plugin: layoutPlugin
        })
      )
    }
  }
}

/**
 * 顶栏入口的贡献实现。
 *
 * 不是 `@Single`：入口随 `插件市场入口` 这个可装卸条目的 Fiber 存在，
 * 由它的 `apply` 用 `ctx.di.contribute()` 登记；卸载时容器自动摘除。
 */
class PluginMarketHeaderContribution extends LayoutHeaderContribution {
  readonly component = PluginMarketLauncher
  // 排在租户选择器（100）之后：同属平台级操作，聚在一起。
  override readonly order = 120
  readonly className = 'header-plugin-market'

  constructor(readonly id: string) {
    super()
  }
}

/**
 * 插件市场的顶栏入口。
 *
 * 市场组件进壳的槽位，是**壳**的知识：本包认识 `LayoutHeaderContribution`（自己声明的），
 * 也认识 `PluginMarketLauncher`（peer 的公开导出）；市场包反过来一行都不用知道布局。
 *
 * 贡献用 `ctx.di.contribute()` 而不是 `@Single()`：本插件是可装卸的市场条目，
 * 贡献必须随它的 Fiber 一起回收。`plugin-market` 由 `@zjarlin/plugin-market/di` 在
 * `after-app` 里同步建好（两段式：服务先立、再 `inject: ['vue-app']` 塞进组件树）。
 */
@Single(CompiletimePlugin)
export class PluginMarketHeaderCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '插件市场入口',
    description: '在顶栏提供插件市场的入口按钮。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn = [LayoutRuntimeCompiletimePlugin]

  override apply(root: Context): void {
    root.di.contribute(LayoutHeaderContribution, new PluginMarketHeaderContribution(this.id))
  }
}

/**
 * 顶栏的**主题切换**按钮。
 *
 * 这条贡献以前是 `ShellHeader.vue` 模板里写死的一段 `<button>`：同一个槽位，
 * 租户选择器与市场入口走 `contribute()`、主题按钮却走模板，于是「顶栏加一个入口」
 * 在代码里有两种写法，文档里的 `LayoutHeaderContribution` 也解释不了它为什么不在容器里。
 *
 * 现在它是一条普通贡献（`shell/theme-header.ts`）：壳只按 `order` 渲染，
 * 主题组件自己读 `settings.dark`（与设置抽屉、登录页同一份宿主偏好）。
 *
 * 生命周期仍是 `@Single(CompiletimePlugin)` + `apply()`：主题是壳的内核能力，
 * 不随任何业务包装卸，所以不需要「可卸载」的语义 —— 但**注册方式**和业务贡献完全一致，
 * 这才是这条扩展点存在的意义。
 */
@Single(CompiletimePlugin)
export class LayoutHeaderThemeCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '顶栏主题切换',
    description: '在顶栏提供深色 / 浅色模式切换按钮。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn = [LayoutRuntimeCompiletimePlugin]

  override apply(root: Context): void {
    root.di.contribute(LayoutHeaderContribution, new ThemeToggleHeaderContribution())
  }
}

/**
 * 顶栏的**菜单搜索**按钮（`Ctrl/Cmd+K`）。
 *
 * 它和主题按钮一样是壳的内核能力：菜单树由本包的 `MENU_ITEMS` 提供、跳转用的是
 * `vue-router` 的同一个 `router`，两者都不能借给业务包。区别在于**谁来画** ——
 * 主题组件只读 `settings.dark`，而搜索要消费菜单数据，所以它是一条普通贡献
 * （`shell/menu-search-header.ts`），而不是 `ShellHeader.vue` 里写死的第四个按钮；
 * 壳里写死的按钮仍是全屏 / 设置 / 头像三个。
 *
 * `dependsOn` 只钉「布局运行时」：这条贡献不读 `ctx.page`，但要保证装载顺序上
 * 与市场入口、主题按钮处在同一段（`plugin-order.test.ts` 断言完整序列）。
 */
@Single(CompiletimePlugin)
export class LayoutHeaderMenuSearchCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '顶栏菜单搜索',
    description: '在顶栏提供菜单搜索按钮与 Ctrl/Cmd+K 快捷键。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn = [LayoutRuntimeCompiletimePlugin]

  override apply(root: Context): void {
    root.di.contribute(LayoutHeaderContribution, new MenuSearchHeaderContribution())
  }
}

/**
 * 设置中心的两个实例级配置页签：环境键值（配置中心）与数据库连接。
 *
 * 这条插件存在的原因是**依赖方向**：两个页签的正文都在 `@zjarlin/config-center`，
 * 而 config-center 在本包下游（它要读本包的 `settings` 与身份）。页签 token
 * （`SettingsTabContribution`）与消费方（`SettingsDrawer.vue`）都在本包，按
 * 「token、实现、消费方同包」的判据，注册动作归这里；能力包只出正文与端点。
 *
 * 历史背景：这两个页签原先住在已删除的 `database-settings` 包，那个包为了页签
 * 反向依赖了本包与市场。把正文收回 `@zjarlin/config-center`、注册收回本包之后，
 * 它不再有存在理由。
 */
@Single(CompiletimePlugin)
export class SettingsTabsCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '实例设置页签',
    description: '在设置中心提供配置中心与数据库连接两个页签。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn = [LayoutRuntimeCompiletimePlugin]

  override apply(root: Context): void {
    for (const contribution of SETTINGS_TAB_CONTRIBUTIONS) {
      root.di.contribute(SettingsTabContribution, contribution)
    }
  }
}
