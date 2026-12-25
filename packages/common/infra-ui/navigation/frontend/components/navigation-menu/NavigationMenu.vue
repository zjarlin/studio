<script lang="tsx">
import { UiMenu, UiScrollbar } from '@zjarlin/ui-overlay'
import { defineComponent, type PropType } from 'vue'
import { useRenderMenuItem } from './useRenderMenuItem'
import type { NavigationItem, NavigationMove } from './types'
import { useMenuDrag } from './useMenuDrag'
import './menu.css'

export default defineComponent({
  name: 'NavigationMenu',
  props: {
    items: { type: Array as PropType<NavigationItem[]>, required: true },
    activeId: { type: String, default: '' },
    mode: {
      type: String as PropType<'vertical' | 'horizontal'>,
      default: 'vertical'
    },
    collapsed: { type: Boolean, default: false },
    uniqueOpened: { type: Boolean, default: true },
    /**
     * 配色取向：侧栏（默认，暗底）或顶栏（跟随面板底色与正文色）。
     *
     * Element Plus 把下面三个颜色写成 `el-menu` 的内联 CSS 变量，父级样式表无法覆盖，
     * 所以只能在这里换一组值；布局壳不另抄一份菜单实现。
     */
    tone: {
      type: String as PropType<'sidebar' | 'header'>,
      default: 'sidebar'
    },
    canDrag: {
      type: Function as PropType<(item: NavigationItem) => boolean>,
      default: () => false
    },
    canDrop: {
      type: Function as PropType<(move: NavigationMove) => boolean>,
      default: () => false
    }
  },
  emits: {
    select: (_id: string) => true,
    // 第二个参数是命中节点透传的宿主数据，公共菜单不解释它。
    contextmenu: (_item: NavigationItem, _event: MouseEvent) => true,
    move: (_move: NavigationMove) => true
  },
  setup(props, { emit, slots }) {
    const { bindings } = useMenuDrag({
      canDrag: (item) => props.mode === 'vertical' && !props.collapsed && props.canDrag(item),
      canDrop: (move) => props.canDrop(move),
      onMove: (move) => emit('move', move)
    })
    const { renderMenuItem } = useRenderMenuItem(
      (item) => slots.icon?.({ item }),
      (item, event) => emit('contextmenu', item, event),
      bindings
    )
    const renderMenu = () => (
      <UiMenu
        class="navigation-menu__tree"
        defaultActive={props.activeId}
        mode={props.mode}
        collapse={props.mode === 'vertical' && props.collapsed}
        uniqueOpened={props.mode === 'vertical' && props.uniqueOpened}
        backgroundColor={
          props.tone === 'header' ? 'transparent' : 'var(--left-menu-bg-color, var(--el-bg-color))'
        }
        textColor={
          props.tone === 'header'
            ? 'var(--el-text-color-regular)'
            : 'var(--left-menu-text-color, var(--el-text-color-primary))'
        }
        activeTextColor={
          props.tone === 'header'
            ? 'var(--el-color-primary)'
            : 'var(--left-menu-text-active-color, var(--el-color-primary))'
        }
        popperClass={
          props.tone === 'header'
            ? 'navigation-menu-popper navigation-menu-popper--panel'
            : 'navigation-menu-popper'
        }
        onSelect={(id: string) => emit('select', id)}
      >
        {{ default: () => renderMenuItem(props.items) }}
      </UiMenu>
    )

    return () => (
      <div
        class={[
          'navigation-menu',
          `navigation-menu--${props.mode}`,
          { 'navigation-menu--tone-header': props.tone === 'header' }
        ]}
      >
        {props.mode === 'horizontal' ? renderMenu() : <UiScrollbar>{renderMenu()}</UiScrollbar>}
      </div>
    )
  }
})
</script>
