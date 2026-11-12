<script lang="tsx">
import { defineComponent, type PropType } from 'vue'
import { ElMenu, ElScrollbar } from 'element-plus'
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
      <ElMenu
        class="navigation-menu__tree"
        defaultActive={props.activeId}
        mode={props.mode}
        collapse={props.mode === 'vertical' && props.collapsed}
        uniqueOpened={props.mode === 'vertical' && props.uniqueOpened}
        backgroundColor="var(--left-menu-bg-color, var(--el-bg-color))"
        textColor="var(--left-menu-text-color, var(--el-text-color-primary))"
        activeTextColor="var(--left-menu-text-active-color, var(--el-color-primary))"
        popperClass="navigation-menu-popper"
        onSelect={(id: string) => emit('select', id)}
      >
        {{ default: () => renderMenuItem(props.items) }}
      </ElMenu>
    )

    return () => (
      <div class={['navigation-menu', `navigation-menu--${props.mode}`]}>
        {props.mode === 'horizontal' ? renderMenu() : <ElScrollbar>{renderMenu()}</ElScrollbar>}
      </div>
    )
  }
})
</script>
