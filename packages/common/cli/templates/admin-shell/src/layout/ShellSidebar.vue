<script setup lang="ts">
import { NavigationMenu, type NavigationItem } from '@ui-kit/components/NavigationMenu'
import { settings } from '@/config'
import { t } from '@/locales'
import Logo from './Logo.vue'
import { iconFor } from './menuIcons'

/**
 * 侧栏：Logo + 导航树。
 *
 * 只负责渲染；菜单树来自 `useMenuNavigation`，跳转由 AdminLayout 处理。
 */
defineProps<{
  items: NavigationItem[]
  activePath: string
  collapsed: boolean
  /** 移动端抽屉关闭时侧栏对辅助技术不可见（:inert），避免 Tab 走进不可见菜单。 */
  inert: boolean
}>()

const emit = defineEmits<{ select: [id: string] }>()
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
        @select="(id: string) => emit('select', id)"
      >
        <template #icon="{ item }">
          <ElIcon :size="16"><component :is="iconFor(item.icon)" /></ElIcon>
        </template>
      </NavigationMenu>
    </nav>
  </aside>
</template>
