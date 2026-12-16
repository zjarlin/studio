<script setup lang="ts">
import { NavigationMenu, type NavigationItem, type NavigationMove } from '@zjarlin/navigation/menu'
import { settings } from '@zjarlin/config-center/host'
import { t } from '@zjarlin/i18n/messages'
import { computed, ref, watch } from 'vue'
import Logo from './Logo.vue'
import ShellMenuRail from './ShellMenuRail.vue'
import { iconFor } from './menuIcons.ts'
import { activeRootOf, columnItemsOf, isLeafMenu } from './menuMode.ts'

/**
 * 双栏侧栏：左栏一级菜单，右栏当前一级的子项。
 *
 * 和 `ShellSidebar` 一样只负责渲染：跳转、排序、右键都 emit 给 `AdminLayout`。
 * 唯一的内部状态是「用户刚点开的是哪一支」—— 它不是第二份导航数据，只是
 * 「右列暂时看哪一支」的选择，路由一变就重新跟随路由。
 *
 * 一级项自身是页面（没有子项）时，点它直接跳转；右列退化成只有它自己一项，
 * 避免右列空着让人以为点击没生效。
 */
const props = defineProps<{
  items: NavigationItem[]
  activePath: string
  collapsed: boolean
  /** 移动端抽屉关闭时侧栏对辅助技术不可见（:inert），避免 Tab 走进不可见菜单。 */
  inert: boolean
  canDrag: (item: NavigationItem) => boolean
  canDrop: (move: NavigationMove) => boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  move: [move: NavigationMove]
  contextmenu: [item: NavigationItem, event: MouseEvent]
  /** 折叠态点目录：先把右列展开，否则「点了没反应」（右列本来就没画）。 */
  expand: []
}>()

const routeRoot = computed(() => activeRootOf(props.items, props.activePath))
// 路由先说话：换了页面就切到那一支；用户点开别的一级项时再临时覆盖。
const selectedId = ref<string>()
watch(
  () => routeRoot.value?.id,
  (id) => {
    if (id) selectedId.value = id
  },
  { immediate: true }
)

const activeRoot = computed(
  () => props.items.find((item) => item.id === selectedId.value) ?? routeRoot.value ?? props.items[0]
)
const columnItems = computed(() => columnItemsOf(activeRoot.value))

const selectRoot = (item: NavigationItem) => {
  if (isLeafMenu(item)) {
    emit('select', item.id)
    return
  }
  selectedId.value = item.id
  emit('expand')
}
</script>

<template>
  <aside class="app-sidebar app-sidebar--columns" :inert="inert">
    <Logo v-if="settings.showLogo" :collapsed="collapsed" />
    <div class="app-sidebar-columns">
      <ShellMenuRail :items="items" :active-id="activeRoot?.id ?? ''" :label="t('app.menuRoots')"
        @select="selectRoot"
        @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)" />
      <nav v-if="!collapsed" :aria-label="t('app.navigation')" class="app-submenu-column">
        <p v-if="activeRoot" class="app-submenu-title">{{ activeRoot.label }}</p>
        <NavigationMenu :items="columnItems" :active-id="activePath" :unique-opened="settings.uniqueOpened"
          :can-drag="canDrag" :can-drop="canDrop" @move="(move: NavigationMove) => emit('move', move)"
          @select="(id: string) => emit('select', id)"
          @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)">
          <template #icon="{ item }">
            <ElIcon :size="16">
              <component :is="iconFor(item.icon)" />
            </ElIcon>
          </template>
        </NavigationMenu>
      </nav>
    </div>
  </aside>
</template>
