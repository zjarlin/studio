export interface NavigationItem {
  id: string
  label: string
  icon?: string
  /**
   * 宿主附加的不透明数据，随 select/contextmenu 原样传出。
   * 组件不读取也不解释它，避免公共菜单绑定路由、权限或业务实体。
   */
  data?: unknown
  children?: NavigationItem[]
}

export interface NavigationSearchEntry {
  id: string
  label: string
  breadcrumb: string
}

export interface NavigationMove {
  source: NavigationItem
  target: NavigationItem
  position: 'before' | 'after'
}
