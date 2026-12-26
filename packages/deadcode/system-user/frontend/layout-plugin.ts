import type { Context } from '@deepseek-ai/cordis'
import {
  SidebarMenuAdminContribution,
  SidebarMenuSortContribution,
  type LayoutPlugin,
} from '@zjarlin/layout'
import SidebarMenuAdminLayer from './components/sidebar-menu-admin-layer/SidebarMenuAdminLayer.vue'
import { useSidebarMenuSort } from './components/sidebar-menu-admin-layer/useSidebarMenuSort.ts'

/**
 * 侧栏菜单右键管理。
 *
 * 两条贡献都用 `ctx.di.contribute()`：本插件可装卸，卸载后侧栏必须回到只读导航。
 * 排序工厂延迟到布局 Fiber 内创建（`create` 在消费方调用时才建实例）。
 */
class SidebarMenuAdminContributionImpl extends SidebarMenuAdminContribution {
  readonly id = 'system-user/sidebar-menu-admin'
  readonly component = SidebarMenuAdminLayer
}

class SidebarMenuSortContributionImpl extends SidebarMenuSortContribution {
  readonly id = 'system-user/sidebar-menu-sort'
  readonly create = useSidebarMenuSort
}

/** 用户包的菜单管理与排序扩展。 */
const plugin: LayoutPlugin = {
  name: 'system-user/layout',
  inject: ['di'],
  apply(ctx: Context) {
    ctx.di.contribute(SidebarMenuAdminContribution, new SidebarMenuAdminContributionImpl())
    ctx.di.contribute(SidebarMenuSortContribution, new SidebarMenuSortContributionImpl())
  },
}

export default plugin
