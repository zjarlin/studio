<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon, UiBreadcrumb, UiBreadcrumbItem } from '@zjarlin/ui-overlay'
import { NavigationMenu, type NavigationItem } from '@zjarlin/navigation/menu'
import type { MenuMode } from './menuMode.ts'
import type { HeaderHome } from './types.ts'
import { computed } from 'vue'

/**
 * 顶栏骨架：菜单形态、折叠按钮、面包屑和右侧动作槽。
 *
 * 组件不读取宿主设置、认证或路由：品牌、菜单数据、页面标题和动作区都由调用方传入。
 * 主应用与独立宿主共用这里的顶部菜单、面包屑和按钮结构，各自只装配自己的动作。
 */
const props = withDefaults(defineProps<{
  menuItems: NavigationItem[]
  menuMode?: MenuMode
  collapsed: boolean
  isMobile: boolean
  showBreadcrumb: boolean
  showLogo?: boolean
  home: HeaderHome
  routePath: string
  pageTitle: string
  navigationLabel: string
  toggleLabel: string
  iconFor: (name?: string) => string | undefined
  menuId?: string
}>(), {
  menuMode: 'side',
  showLogo: true
})

const emit = defineEmits<{
  toggleMenu: []
  select: [id: string]
  contextmenu: [item: NavigationItem, event: MouseEvent]
}>()

const isTopMenu = computed(() => props.menuMode === 'top' && !props.isMobile)
</script>

<template>
  <header>
    <div class="header-navigation">
      <template v-if="isTopMenu">
        <slot v-if="props.showLogo" name="brand" :collapsed="false" />
        <nav :id="props.menuId" class="app-header-menu" :aria-label="props.navigationLabel">
          <NavigationMenu
            mode="horizontal"
            tone="header"
            :items="props.menuItems"
            :active-id="props.routePath"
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
      </template>
      <button v-else type="button" class="icon-button" :aria-label="props.toggleLabel" @click="emit('toggleMenu')">
        <UiIcon>
          <Icon name="ep:expand" v-if="props.collapsed" />
          <Icon name="ep:fold" v-else />
        </UiIcon>
      </button>
      <UiBreadcrumb v-if="props.showBreadcrumb && !isTopMenu" separator="/" class="app-breadcrumb">
        <UiBreadcrumbItem :to="{ path: props.home.path }">
          <UiIcon v-if="props.home.icon" class="breadcrumb-icon">
            <Icon :icon="props.iconFor(props.home.icon)" />
          </UiIcon>{{ props.home.title }}
        </UiBreadcrumbItem>
        <UiBreadcrumbItem v-if="props.routePath !== props.home.path">{{ props.pageTitle }}</UiBreadcrumbItem>
      </UiBreadcrumb>
    </div>
    <div class="header-actions">
      <slot name="actions" />
    </div>
  </header>
</template>
