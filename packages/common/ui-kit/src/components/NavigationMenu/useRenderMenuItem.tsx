import { ElMenuItem, ElSubMenu } from 'element-plus'
import type { VNodeChild } from 'vue'
import type { NavigationItem } from './types'

// 图标由宿主插槽提供，公共菜单不绑定图标库、路由或国际化实例。
// 右键同样只把命中的节点交还宿主，菜单项内容（重命名、移动、新建）由宿主决定。
export function useRenderMenuItem(
  renderIcon: (item: NavigationItem) => VNodeChild,
  onContextMenu?: (item: NavigationItem, event: MouseEvent) => void,
  dragBindings?: (item: NavigationItem) => Record<string, unknown>
) {
  const renderTitle = (item: NavigationItem) => (
    <span class="navigation-menu__title">{item.label}</span>
  )

  const contextHandler = (item: NavigationItem) =>
    onContextMenu
      ? {
          onContextmenu: (event: MouseEvent) => {
            // 子项右键不应同时触发所属目录；由命中节点自行上报。
            event.preventDefault()
            event.stopPropagation()
            onContextMenu(item, event)
          }
        }
      : undefined

  const renderMenuItem = (items: NavigationItem[]): VNodeChild[] =>
    items.map((item) => {
      if (!item.children?.length) {
        return (
          <ElMenuItem
            key={item.id}
            index={item.id}
            {...contextHandler(item)}
            {...dragBindings?.(item)}
          >
            {{
              default: () => renderIcon(item),
              title: () => renderTitle(item)
            }}
          </ElMenuItem>
        )
      }
      return (
        <ElSubMenu
          key={item.id}
          index={item.id}
          {...contextHandler(item)}
          {...dragBindings?.(item)}
        >
          {{
            title: () => [renderIcon(item), renderTitle(item)],
            default: () => renderMenuItem(item.children ?? [])
          }}
        </ElSubMenu>
      )
    })

  return { renderMenuItem }
}
