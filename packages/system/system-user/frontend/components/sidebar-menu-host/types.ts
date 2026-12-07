import type { ContextMenuItem } from '@ui-kit/components/context-menu'
import type { MenuNodeData } from '@ui-kit/features/navigation/catalog.mjs'

/**
 * 右键弹层里的四项：展示描述直接复用通用右键菜单的条目类型。
 *
 * 这里不再声明第二份 `SidebarContextMenuItem` —— 那只是给同一组字段换个名字，
 * 换名字换不来语义，只会让通用件与业务件各改一半。
 */
export type SidebarContextMenuItem = ContextMenuItem

/**
 * 侧栏菜单节点随 `NavigationItem.data` 透传的菜单身份。
 *
 * 唯一来源是 `@ui-kit/features/navigation/catalog.mjs` 的 `MenuNodeData`：
 * 导航构建时把行字段写进去，右键管理与排序工厂读回来。这里只做别名，
 * 不重新声明字段 —— 两份定义各改一边时，字段名会在运行期悄悄对不上。
 *
 * `menuId` / `menuParentId` 是**编号的字符串形态**：`system_menu.id` 是 19 位
 * `bigint`，写成 `number` 会被 `Number()` 截掉末几位，症状是「打开的是隔壁那条」。
 */
export type SidebarMenuRef = MenuNodeData

/** 右键命中的菜单节点：身份 + 当前显示文案。 */
export interface SidebarMenuTarget extends SidebarMenuRef {
  label: string
}
