export interface NavigationItem {
  id: string
  label: string
  icon?: string
  children?: NavigationItem[]
}

export interface NavigationSearchEntry {
  id: string
  label: string
  breadcrumb: string
}
