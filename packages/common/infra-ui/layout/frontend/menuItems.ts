import { treeMap } from '@studio/common/infra/tree-kit/shared'
import type { NavigationItem } from '@ui-kit/components/navigation-menu'
import type { NavigationItem as ShellNavigationItem } from '@ui-kit/features/navigation/catalog.mjs'

/**
 * 壳导航树 → 共享菜单项。
 *
 * 图标由宿主的 #icon 插槽提供（不把图标库绑进公共组件）；节点身份
 * （menuId/menuType/menuParentId）随 `data` 透传，侧栏右键管理靠它回填表单。
 *
 * 用 `treeMap` 而不是自己递归：空 `children` 数组会被导航组件判成「有子节点」
 * 并画出展开箭头，`treeMap` 已经把「子节点全丢时不挂空数组」这件事固化在契约里。
 */
export const toMenuItem = (item: ShellNavigationItem): NavigationItem => ({
    id: item.path,
    label: item.title,
    icon: item.icon,
    data: item.data
})

/** 整棵树一次映射完；只有一个节点时也不走特例路径。 */
export const toMenuItems = (items: readonly ShellNavigationItem[]): NavigationItem[] =>
    treeMap(items as ShellNavigationItem[], { conversion: toMenuItem })
