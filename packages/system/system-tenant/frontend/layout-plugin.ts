import type { Context } from '@deepseek-ai/cordis'
import { LAYOUT_HEADER_SLOT, type LayoutPlugin } from '@zjarlin/layout'
import TenantSelect from './components/TenantSelect.vue'

/** 租户包的顶栏扩展：功能包自己声明 UI，宿主不再手工传组件。 */
const plugin: LayoutPlugin = {
  name: 'system-tenant/layout',
  inject: ['layout'],
  apply(ctx: Context) {
    ctx.layout.register(LAYOUT_HEADER_SLOT, {
      id: 'system-tenant/tenant-selector',
      component: TenantSelect,
      order: 100,
      className: 'header-tenant-select',
    })
  },
}

export default plugin
