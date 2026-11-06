export interface MenuRecord {
  id: number | string
  name: string
  path: string
  parentId?: number | string
  permission?: string
  type?: number
  sort?: number
  status?: number
  visible?: boolean
  icon?: string
  component?: string
  keepAlive?: boolean
  alwaysShow?: boolean
  createTime?: string
  children?: MenuRecord[]
}

export interface NavigationItem {
  path: string
  title: string
  icon: string
  children?: NavigationItem[]
}

export function buildNavigation(
  menus: readonly MenuRecord[],
  availablePaths: Iterable<string>
): NavigationItem[]
export function collectAccessiblePaths(
  menus: readonly MenuRecord[] | null | undefined,
  availablePaths: Iterable<string>
): Set<string> | null
export function collectNoCachePaths(
  menus: readonly MenuRecord[] | null | undefined,
  availablePaths?: Iterable<string>
): Set<string>
