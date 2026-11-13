<script setup lang="ts">
import { NavigationMenu, type NavigationItem, type NavigationMove } from '@ui-kit/components/NavigationMenu'
import { settings } from '@ui-kit/host/config'
import { t } from '@ui-kit/locales/index.ts'
import Logo from './Logo.vue'
import { iconFor } from './menuIcons.ts'

/**
 * 侧栏：Logo + 导航树。
 *
 * 只负责「怎么画」，不持有导航数据 —— 菜单树来自 `useMenuNavigation`，
 * 右键管理由 AdminLayout 接到 `SidebarMenuAdminLayer`。拖动排序的回调也由上层传入，
 * 因为保存（调接口 + 重取导航）属于壳的装配层，不属于渲染层。
 */
defineProps<{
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
}>()
</script>

<template>
  <aside class="app-sidebar" :inert="inert">
    <Logo v-if="settings.showLogo" :collapsed="collapsed" />
    <nav :aria-label="t('app.navigation')" class="app-navigation">
      <NavigationMenu
        :items="items"
        :active-id="activePath"
        :collapsed="collapsed"
        :unique-opened="settings.uniqueOpened"
        :can-drag="canDrag"
        :can-drop="canDrop"
        @move="(move: NavigationMove) => emit('move', move)"
        @select="(id: string) => emit('select', id)"
        @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)"
      >
        <template #icon="{ item }">
          <ElIcon :size="16">
            <component :is="iconFor(item.icon)" />
          </ElIcon>
        </template>
      </NavigationMenu>
    </nav>
  </aside>
</template>
