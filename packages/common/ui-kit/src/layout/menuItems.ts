import type { NavigationItem } from '@ui-kit/components/NavigationMenu'
import type { NavigationItem as ShellNavigationItem } from '@ui-kit/features/navigation/catalog.mjs'

/**
 * 壳导航树 → 共享菜单项。
 *
 * 图标由宿主的 #icon 插槽提供（不把图标库绑进公共组件）；节点身份
 * （menuId/menuType/menuParentId）随 `data` 透传，侧栏右键管理靠它回填表单。
 */
export const toMenuItem = (item: ShellNavigationItem): NavigationItem => ({
  id: item.path,
  label: item.title,
  icon: item.icon,
  data: item.data,
  ...(item.children?.length ? { children: item.children.map(toMenuItem) } : {})
})
