import { ElMenuItem, ElSubMenu } from 'element-plus'
import type { VNodeChild } from 'vue'
import type { NavigationItem } from './types'

// 图标由宿主插槽提供，公共菜单不绑定图标库、路由或国际化实例。
export function useRenderMenuItem(renderIcon: (item: NavigationItem) => VNodeChild) {
  const renderTitle = (item: NavigationItem) => (
    <span class="navigation-menu__title">{item.label}</span>
  )

  const renderMenuItem = (items: NavigationItem[]): VNodeChild[] =>
    items.map((item) => {
      if (!item.children?.length) {
        return (
          <ElMenuItem key={item.id} index={item.id}>
            {{
              default: () => renderIcon(item),
              title: () => renderTitle(item)
            }}
          </ElMenuItem>
        )
      }
      return (
        <ElSubMenu key={item.id} index={item.id}>
          {{
            title: () => [renderIcon(item), renderTitle(item)],
            default: () => renderMenuItem(item.children ?? [])
          }}
        </ElSubMenu>
      )
    })

  return { renderMenuItem }
}
