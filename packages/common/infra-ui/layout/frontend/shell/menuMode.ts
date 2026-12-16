import type { NavigationItem } from '@zjarlin/navigation/menu'
import type { ShellMenuMode } from '@zjarlin/config-center/shared'

/**
 * 桌面壳的菜单形态与「双栏 / 顶部」两种形态要用的树切分。
 *
 * 这里只有纯函数：哪个一级菜单是当前项、双栏右列该显示谁、顶栏是否要把一级项
 * 拍平成可点的入口。**显隐不在这里判断** —— 显隐的唯一判据是后端行的 `visible`
 * （源码 `v-meta.hidden`），进来之前已经由 `useMenuNavigation` 过滤完了。
 */

export type MenuMode = ShellMenuMode

export const MENU_MODES: readonly MenuMode[] = ['side', 'columns', 'top']

/** 移动端只认单列侧栏：抽屉里放不下双栏，顶栏也放不下一排一级菜单。 */
export const menuModeForViewport = (mode: MenuMode, isMobile: boolean): MenuMode =>
  isMobile ? 'side' : mode

/**
 * 路径命中：按段比较，`/iot` 命中 `/iot/device`，但 `/iot-x` 不算 `/iot` 的子项。
 *
 * 菜单 id 就是路由路径（`menuItems.ts` 的约定），所以这里只按路径语义比。
 */
const pathHit = (candidate: string, path: string): boolean =>
  Boolean(candidate) &&
  (candidate === path ||
    (path.startsWith(candidate) &&
      (candidate.endsWith('/') || path.charAt(candidate.length) === '/')))

const containsPath = (item: NavigationItem, path: string): boolean =>
  item.id === path || (item.children?.some((child) => containsPath(child, path)) ?? false)

/** 一级菜单里命中当前路径的那一支；多个命中取最长（`/iot/device` 优先于 `/iot`）。 */
export const activeRootOf = (
  roots: readonly NavigationItem[],
  activePath: string
): NavigationItem | undefined => {
  let hit: NavigationItem | undefined
  for (const item of roots) {
    // 目录 ID 可以只是宿主生成的内部键；先看子项里有没有真实落点，再退回路径前缀匹配。
    if (!containsPath(item, activePath) && !pathHit(item.id, activePath)) continue
    if (!hit || item.id.length > hit.id.length) hit = item
  }
  return hit
}

/**
 * 双栏右列的菜单项：当前一级菜单的子项；一级本身就是页面时退化成它自己。
 *
 * 叶级一级项（/home、/login-log 这类）在双栏形态里不应该让右列空着 ——
 * 空列会让左栏那一下点击看起来没反应，用户只能猜「是不是没权限」。
 */
export const columnItemsOf = (root: NavigationItem | undefined): NavigationItem[] => {
  if (!root) return []
  return root.children?.length ? root.children : [root]
}

/**
 * 一级项是否「自己就是一个可打开的页面」。
 *
 * 有子项的目录节点只切列 / 展开浮层，不跳转：它的 id 是目录路径（`/system`），
 * 直接 push 会落到 404。真正的落点由子项给出。
 */
export const isLeafMenu = (item: NavigationItem): boolean => !item.children?.length
