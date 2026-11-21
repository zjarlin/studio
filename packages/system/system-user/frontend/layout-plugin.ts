import type { Context } from '@deepseek-ai/cordis'
import {
  LAYOUT_SIDEBAR_MENU_ADMIN_SLOT,
  LAYOUT_SIDEBAR_MENU_SORT_SLOT,
  registerLayout,
  type LayoutPlugin,
} from '@zjarlin/layout'
import SidebarMenuAdminLayer from './components/sidebar-menu-admin/SidebarMenuAdminLayer.vue'
import { useSidebarMenuSort } from './components/sidebar-menu-admin/useSidebarMenuSort.ts'

/** 用户包的菜单管理与排序扩展：排序工厂延迟到布局 Fiber 内创建。 */
const plugin: LayoutPlugin = {
  name: 'system-user/layout',
  inject: ['layout'],
  apply(ctx: Context) {
    registerLayout(ctx, LAYOUT_SIDEBAR_MENU_ADMIN_SLOT, {
      id: 'system-user/sidebar-menu-admin',
      component: SidebarMenuAdminLayer,
    })
    registerLayout(ctx, LAYOUT_SIDEBAR_MENU_SORT_SLOT, {
      id: 'system-user/sidebar-menu-sort',
      create: useSidebarMenuSort,
    })
  },
}

export default plugin

