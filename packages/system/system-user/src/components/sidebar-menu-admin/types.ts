/** 侧栏右键菜单的一项；只描述展示与命令键，行为由宿主传入的回调处理。 */
export interface SidebarContextMenuItem {
  key: string
  label: string
  icon?: string
  divided?: boolean
  danger?: boolean
}

/**
 * 侧栏菜单节点随 `NavigationItem.data` 透传的宿主身份。
 *
 * 共享菜单组件不解释它；导航树由宿主构建时把菜单管理的行字段原样放进来，
 * 右键管理才能知道「改哪一条、新菜单挂在谁下面」。
 */
export interface SidebarMenuRef {
  menuId?: number
  menuType?: number
  menuParentId?: number
}

/** 右键命中的菜单节点：身份 + 当前显示文案。 */
export interface SidebarMenuTarget extends SidebarMenuRef {
  label: string
}
