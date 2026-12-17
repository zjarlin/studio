import type { MenuMode } from './menuMode'

export interface LayoutSettingsLabels {
  section: string
  menuMode: string
  menuModes: Record<MenuMode, string>
  showLogo: string
  showBreadcrumb: string
  showTagsIcon: string
  uniqueOpened: string
  collapsed: string
  showTagsView: string
  compact?: string
}
