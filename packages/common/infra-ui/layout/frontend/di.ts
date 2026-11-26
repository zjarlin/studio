// `@zjarlin/layout` 的内核插件：**壳自己的接线全部住在这里**。
//
// 四个插件都只碰「壳」这一层的东西，没有一件是某个应用独有的：
//
// | 插件 | 做什么 | 以前在哪 |
// | --- | --- | --- |
// | 布局运行时 | 发布 `ctx.page` 页面查询接缝 | 本文件 |
// | 布局扩展 | 直接把依赖包导出的 `./layout-plugin` 投影成市场条目 | 宿主 `cordis-plugins/layout.ts`（已删除） |
// | 插件市场入口 | 把市场的 `PluginMarketLauncher` 贡献进 `LayoutHeaderContribution` | 宿主 `cordis-plugins/plugin-market-header.ts`（已删除） |
// | Vant | 注册移动端组件库（`MobileLayout` 的 `van-tabbar` 底栏约定） | 宿主 `cordis-plugins/providers.ts`（已删除该插件） |
//
// 依赖方向只有一条：**壳认识市场，市场不认识壳**。`@zjarlin/plugin-market` 是本包的
// peer（见 `package.json`），反过来（市场 import `LayoutHeaderContribution`）会在
// `feature-package-check` 里变成 `layout ↔ plugin-market` 的成环 —— 所以「市场按钮长在顶栏上」
// 这句话只能由壳来说，市场那边一行都不用加。
//
// 宿主侧只剩一句副作用 `import '@zjarlin/layout/di'`（或由 `virtual:cordis-plugins` 自动导入）；
// 换一个管理后台宿主，这四个插件跟着包走，不用再抄一遍。
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { createPluginMarketRegistration, PluginMarketLauncher } from '@zjarlin/plugin-market'
import { createVuePlugin } from '@zjarlin/cordis-ext/frontend/vue-app'
import { PluginMarketCompiletimePlugin } from '@zjarlin/plugin-market/di'
import Vant from 'vant'
import 'vant/lib/index.css'
import { pageRuntime } from './page/page-runtime.ts'
import { LayoutHeaderContribution } from './shell/extensions.ts'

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
 * 布局扩展条目：把直接依赖包导出的 `./layout-plugin` 装载成市场条目。
 *
 * `virtual:layout-plugins` 由宿主的 `layoutPlugins()` 构建期插件生成，只扫宿主
 * `package.json` 的**直接依赖**里导出 `./layout-plugin` 的包 —— 所以这里拿到的永远是
 * 「这个应用真的装了哪些布局扩展」，本包不列任何具体功能包名。
 *
 * **动态 import 而不是顶层 import**：虚拟模块只存在于 Vite 构建期。写成顶层 import 会让
 * `@zjarlin/layout/di` 在单测 / SSR / 别的构建器里一加载就 `Cannot find module`，
 * 而「装载布局扩展」这件事本身只在真实宿主里才发生。生成物里除了这个数组没有别的东西，
 * 拆成独立 chunk 反而让首屏少几个插件的静态权重。
 *
 * 每条清单的 owner 是它自己的 `./layout-plugin` Fiber，市场因此可以单独装卸；
 * 宿主只负责发现与转换，不列举任何具体功能包。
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
    const { layoutPlugins } = await import('virtual:layout-plugins')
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
  // 排在租户选择器（100）与数据库连接（110）之后：同属平台级操作，聚在一起。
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
 * 移动端组件库。
 *
 * `MobileLayout` 的默认底栏靠 `resolveComponent('van-tabbar')` 探活（宿主装了 Vant 才渲染），
 * 现场页（`scada-runtime` 等）在模板里直接写 `van-*` —— 所以「装哪个移动端库、装哪一份样式」
 * 是**壳**的部署决定，跟着本包走。样式只在这里加载一次。
 *
 * `vant` 是本包的 peer（`package.json`），不是 dependency：组件库必须与页面共用同一份实例，
 * 由包自己再装一份会造出两套组件注册与两份 CSS。
 */
@Single(CompiletimePlugin)
export class VantCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: 'Vant',
    description: '注册移动端组件库及全局样式。',
    version: '4.x'
  }

  override readonly phase = 'after-app' as const

  override async apply(root: Context): Promise<void> {
    // `createVuePlugin` 自带 `inject: ['vue-app']`：不需要 `dependsOn`，那个插件由宿主提供，
    // 而「装进应用」只依赖服务名，不依赖类身份。
    await root.plugin(createVuePlugin(this.id, Vant))
  }
}
