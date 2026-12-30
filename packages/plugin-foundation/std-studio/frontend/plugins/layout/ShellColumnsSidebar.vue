<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'
import { NavigationMenu, type NavigationItem, type NavigationMove } from '@zjarlin/navigation/menu'
import { computed, ref, watch } from 'vue'
import ShellMenuRail from './ShellMenuRail.vue'
import { activeRootOf, columnItemsOf, isLeafMenu } from './menuMode.ts'

/**
 * 双栏侧栏：左栏一级菜单，右栏当前一级的子项。
 *
 * 和 `ShellSidebar` 一样只负责渲染：跳转、排序、右键都 emit 给宿主。品牌与图标同样由
 * 调用方注入，布局包不读取宿主设置，宿主间共享同一份切列和选中逻辑。
 *
 * 一级项自身是页面（没有子项）时，点它直接跳转；右列退化成只有它自己一项，
 * 避免右列空着让人以为点击没生效。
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
  menuRootsLabel: string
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
  <aside class="app-sidebar app-sidebar--columns" :class="{ 'is-collapsed': props.collapsed }" :inert="props.inert">
    <slot v-if="props.showLogo" name="brand" :collapsed="props.collapsed" />
    <div class="app-sidebar-columns">
      <ShellMenuRail
        :items="props.items"
        :active-id="activeRoot?.id ?? ''"
        :label="props.menuRootsLabel"
        :icon-for="props.iconFor"
        @select="selectRoot"
        @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)"
      />
      <nav v-if="!props.collapsed" :aria-label="props.navigationLabel" class="app-submenu-column">
        <p v-if="activeRoot" class="app-submenu-title">{{ activeRoot.label }}</p>
        <NavigationMenu
          :items="columnItems"
          :active-id="props.activePath"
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
    </div>
  </aside>
</template>
