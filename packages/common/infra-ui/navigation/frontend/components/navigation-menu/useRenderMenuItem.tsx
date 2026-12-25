import { UiMenuItem, UiSubMenu } from '@zjarlin/ui-overlay'
import type { VNodeChild } from 'vue'
import { offerContextMenu } from './context-menu.ts'
import type { NavigationItem } from './types'

// 图标由宿主插槽提供，公共菜单不绑定图标库、路由或国际化实例。
// 右键同样只把命中的节点交还宿主，菜单项内容（重命名、移动、新建）由宿主决定。
// `preventDefault` 由真正接住这次右键的消费方调用：底座没有菜单管理扩展时，
// 吞掉浏览器原生菜单只会让人以为按钮坏了。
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
          onContextmenu: (event: MouseEvent) =>
            offerContextMenu(event, () => onContextMenu(item, event))
        }
      : undefined

  const renderMenuItem = (items: NavigationItem[]): VNodeChild[] =>
    items.map((item) => {
      if (!item.children?.length) {
        return (
          <UiMenuItem
            key={item.id}
            index={item.id}
            {...contextHandler(item)}
            {...dragBindings?.(item)}
          >
            {{
              default: () => renderIcon(item),
              title: () => renderTitle(item)
            }}
          </UiMenuItem>
        )
      }
      return (
        <UiSubMenu
          key={item.id}
          index={item.id}
          {...contextHandler(item)}
          {...dragBindings?.(item)}
        >
          {{
            title: () => [renderIcon(item), renderTitle(item)],
            default: () => renderMenuItem(item.children ?? [])
          }}
        </UiSubMenu>
      )
    })

  return { renderMenuItem }
}
