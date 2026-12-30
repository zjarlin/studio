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
      // 无图标时插槽返回 undefined；不产出空节点，无头皮肤标题行的 gap 才不会空出一截。
      const rendered = renderIcon(item)
      const icon = rendered === undefined || rendered === null || rendered === false ? undefined : rendered
      if (!item.children?.length) {
        return (
          <UiMenuItem
            key={item.id}
            index={item.id}
            {...contextHandler(item)}
            {...dragBindings?.(item)}
          >
            {{
              default: () => icon,
              title: () => renderTitle(item)
            }}
          </UiMenuItem>
        )
      }
      // UiSubMenu 只渲染 title 插槽，不会把 default 插槽放进标题行；有图标时必须让图标
      // 与标题同处 title 插槽，否则图标 VNode 被丢掉，标题行就只剩文字。
      return (
        <UiSubMenu
          key={item.id}
          index={item.id}
          {...contextHandler(item)}
          {...dragBindings?.(item)}
        >
          {{
            title: () => [icon, renderTitle(item)],
            default: () => renderMenuItem(item.children ?? [])
          }}
        </UiSubMenu>
      )
    })

  return { renderMenuItem }
}
