export { default as AdminLayout } from './AdminLayout.vue'
export { default as MobileLayout } from './mobile/MobileLayout.vue'
export { default as SessionLayout } from './SessionLayout.vue'
export { default as HomeEntry } from './HomeEntry.vue'
export { default as SettingsDrawer } from './SettingsDrawer.vue'
export { default as ShellFooter } from './ShellFooter.vue'
export { default as ShellHeader } from './ShellHeader.vue'
export { default as ShellSidebar } from './ShellSidebar.vue'
export { default as TagsView } from './TagsView.vue'
export { default as UserMenu } from './UserMenu.vue'
export { default as AppIcon } from './AppIcon.vue'
export { default as Logo } from './Logo.vue'
export { default as LogoPicker } from './LogoPicker.vue'
export { useShellLayout } from './useShellLayout.ts'
export { usePageTabs } from './usePageTabs.ts'
export {
  LAYOUT_HEADER_SLOT,
  MOBILE_HEADER_SLOT,
  MOBILE_FOOTER_SLOT,
  LAYOUT_REGISTRY_KEY,
  OPEN_SETTINGS,
  LAYOUT_SETTINGS_SLOT,
  LAYOUT_SIDEBAR_MENU_ADMIN_SLOT,
  LAYOUT_SIDEBAR_MENU_SORT_SLOT,
  LayoutRegistry,
  layoutRuntime,
  useLayoutSlot,
} from './extensions.ts'
export type {
  SettingsTabContribution,
  LayoutContribution,
  LayoutHeaderContribution,
  MobileLayoutContribution,
  LayoutPlugin,
  LayoutSidebarMenuAdminContribution,
  LayoutSidebarMenuSortContribution,
  SidebarMenuSort,
} from './extensions.ts'

export * from './sidebar-menu-admin/index'
