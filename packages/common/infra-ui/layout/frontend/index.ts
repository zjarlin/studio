// 布局扩展契约：壳的实现已合入 std-studio 底座（`frontend/plugins/layout/`）。
// 本包只保留旧功能包仍在使用的扩展点 token，避免两套 shell 实现并存。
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
  SidebarMenuSortContribution,
} from './extensions.ts'
export type { LayoutPlugin, SidebarMenuAdminHandle, SidebarMenuSort } from './extensions.ts'
