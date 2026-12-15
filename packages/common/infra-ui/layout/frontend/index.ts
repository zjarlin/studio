import { defineAsyncComponent } from 'vue'

export { default as PageHost } from './page/PageHost.vue'
export {
  CanvasPage,
  ComponentPage,
  MetadataPage,
  MountPage,
  Page,
  resolvePage,
  type ComponentLoader,
  type ComponentModule,
  type ComponentPageOptions,
  type DocumentPageOptions,
  type MountPageOptions,
  type PageContext,
  type PageKind,
  type PageMeta,
  type PageView
} from './page/page.ts'
export { pageRuntime, PageContributions } from './page/page-runtime.ts'
export const AdminLayout = defineAsyncComponent(() => import('./shell/AdminLayout.vue'))
export { default as AppIcon } from './shell/AppIcon.vue'
export { default as HomeEntry } from './shell/HomeEntry.vue'
export { default as Logo } from './shell/Logo.vue'
export const LogoPicker = defineAsyncComponent(() => import('./shell/LogoPicker.vue'))
export const MobileLayout = defineAsyncComponent(() => import('./shell/MobileLayout.vue'))
export const SettingsDrawer = defineAsyncComponent(() => import('./shell/SettingsDrawer.vue'))
export { default as ShellFooter } from './shell/ShellFooter.vue'
export { default as ShellHeader } from './shell/ShellHeader.vue'
export { default as ShellSidebar } from './shell/ShellSidebar.vue'
export { default as ThemeToggle } from './shell/ThemeToggle.vue'
export { ThemeToggleHeaderContribution } from './shell/theme-header.ts'
export { default as TagsView } from './shell/TagsView.vue'
export { default as UserMenu } from './shell/UserMenu.vue'
export { usePageTabs } from './shell/usePageTabs.ts'
export {
  MENU_ITEMS,
  OPEN_SETTINGS,
  LayoutHeaderAgentContribution,
  LayoutHeaderContribution,
  LayoutOverlayContribution,
  MobileLayoutContribution,
  MobileHeaderContribution,
  MobileNavContribution,
  MobileFooterContribution,
  SettingsTabContribution,
  SidebarMenuAdminContribution,
  SidebarMenuSortContribution
} from './shell/extensions.ts'
export type { LayoutPlugin, SidebarMenuAdminHandle, SidebarMenuSort } from './shell/extensions.ts'
export { useShellLayout } from './shell/useShellLayout.ts'
// 视口断点：壳内（`useShellLayout`）与壳外（登录页选哪一套）共用同一个判据。
// 常量本身住在 `@zjarlin/ui-ports/shared/viewport`（宿主视口端口的一半），这里只是转发 ——
// 登录页（`@zjarlin/login-ui`）只声明了 `@zjarlin/layout` 这个 peer，不想为两个字符串
// 再加一条依赖边。
export { MOBILE_MAX_WIDTH, MOBILE_QUERY, useIsMobile } from './shell/viewport.ts'
// 宿主根组件的选壳 + 会话装配：`ui/src/App.vue` 用它拿到 `shellOf`。
export { useAppShell, type AppShell } from './shell/useAppShell.ts'
export { useMenuNavigation } from './shell/useMenuNavigation.ts'
