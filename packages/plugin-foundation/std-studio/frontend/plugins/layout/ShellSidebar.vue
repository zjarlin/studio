<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'
import { NavigationMenu, type NavigationItem, type NavigationMove } from '@zjarlin/navigation/menu'

/**
 * 单列侧栏：品牌槽 + 导航树。
 *
 * 只负责「怎么画」，不持有导航数据，也不读取宿主设置。品牌与图标都由调用方通过插槽或
 * 纯函数注入，所以主应用和独立宿主可以使用同一份菜单结构，不再各维护一套侧栏组件。
 */
const props = withDefaults(defineProps<{
  items: NavigationItem[]
  activePath: string
  collapsed: boolean
  /** 移动端抽屉关闭时侧栏对辅助技术不可见（:inert），避免 Tab 走进不可见菜单。 */
  inert?: boolean
  showLogo?: boolean
  uniqueOpened?: boolean
  navigationLabel: string
  iconFor: (name?: string) => string | undefined
  canDrag?: (item: NavigationItem) => boolean
  canDrop?: (move: NavigationMove) => boolean
}>(), {
  inert: false,
  showLogo: true,
  uniqueOpened: true,
  canDrag: () => false,
  canDrop: () => false
})

const emit = defineEmits<{
  select: [id: string]
  move: [move: NavigationMove]
  contextmenu: [item: NavigationItem, event: MouseEvent]
}>()
</script>

<template>
  <aside class="app-sidebar" :class="{ 'is-collapsed': props.collapsed }" :inert="props.inert">
    <slot v-if="props.showLogo" name="brand" :collapsed="props.collapsed" />
    <nav :aria-label="props.navigationLabel" class="app-navigation">
      <NavigationMenu
        :items="props.items"
        :active-id="props.activePath"
        :collapsed="props.collapsed"
        :unique-opened="props.uniqueOpened"
        :can-drag="props.canDrag"
        :can-drop="props.canDrop"
        @move="(move: NavigationMove) => emit('move', move)"
        @select="(id: string) => emit('select', id)"
        @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)"
      >
        <template #icon="{ item }">
          <UiIcon v-if="props.iconFor(item.icon)" :size="16">
            <Icon :icon="props.iconFor(item.icon)" />
          </UiIcon>
        </template>
      </NavigationMenu>
    </nav>
  </aside>
</template>
