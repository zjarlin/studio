import type { Context } from '@deepseek-ai/cordis'
import { LayoutHeaderContribution, type LayoutPlugin } from '@zjarlin/layout'
import TenantSelect from './components/TenantSelect.vue'

/**
 * 顶栏贡献：租户选择器。
 *
 * 用 `ctx.di.contribute()` 而不是 `@Single`：本插件是可装卸的市场条目，
 * 贡献必须随它的 Fiber 回收（卸载后顶栏不该留一个点了没反应的租户下拉）。
 * 静态 `@Single` 是同一张表里的另一种生命周期 —— 它随宿主进程存活，卸载摘不掉。
 */
class TenantSelectContribution extends LayoutHeaderContribution {
  readonly id = 'system-tenant/tenant-selector'
  readonly component = TenantSelect
  override readonly order = 100
  readonly className = 'header-tenant-select'
}

/** 租户包的顶栏扩展：功能包自己声明 UI，宿主不再手工传组件。 */
const plugin: LayoutPlugin = {
  name: 'system-tenant/layout',
  inject: ['di'],
  apply(ctx: Context) {
    ctx.di.contribute(LayoutHeaderContribution, new TenantSelectContribution())
  },
}

export default plugin
