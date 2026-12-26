import type { Component } from 'vue'
import type { MenuMode } from './menuMode.ts'

export interface LayoutSettingsLabels {
  section: string
  menuMode: string
  menuModes: Record<MenuMode, string>
  showLogo: string
  showBreadcrumb: string
  autoHideHeader?: string
  showTagsIcon: string
  uniqueOpened: string
  collapsed: string
  showTagsView: string
  compact?: string
}

export interface HeaderHome {
  path: string
  title: string
  icon?: string
}

export interface TagsViewLabels {
  /** 整条页签导航的无障碍名称。 */
  navigation: string
  scrollLeft: string
  scrollRight: string
  refresh: string
  actions: string
  closeTab: string
  commands: Record<string, string>
}

export interface UserMenuExtraCommand {
  command: string
  label: string
  icon?: Component | string
  divided?: boolean
}
