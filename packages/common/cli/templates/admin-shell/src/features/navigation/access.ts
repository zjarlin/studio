import { shallowRef } from 'vue'
import { collectAccessiblePaths, collectNoCachePaths, type MenuRecord } from './catalog.mjs'

// 后端菜单决定可访问路由；null 表示尚未加载或不做裁剪。
const accessiblePaths = shallowRef<Set<string> | null>(null)
const noCachePaths = shallowRef<Set<string>>(new Set())

export const getAccessiblePaths = (): Set<string> | null => accessiblePaths.value
export const getNoCachePaths = (): Set<string> => noCachePaths.value

export const applyMenuAccess = (
  menus: readonly MenuRecord[],
  availablePaths: Iterable<string>
): void => {
  const paths = collectAccessiblePaths(menus, availablePaths)
  accessiblePaths.value = paths
  noCachePaths.value = collectNoCachePaths(menus, availablePaths)
}

export const resetMenuAccess = (): void => {
  accessiblePaths.value = null
  noCachePaths.value = new Set()
}

// 登录页、首页、个人中心和 404 兜底不依赖菜单授权。
const ALWAYS_ALLOWED = new Set(['/login', '/home', '/user/profile'])

export const isPathAccessible = (path: string): boolean => {
  if (ALWAYS_ALLOWED.has(path) || path === '/:pathMatch(.*)*') return true
  return accessiblePaths.value === null || accessiblePaths.value.has(path)
}
