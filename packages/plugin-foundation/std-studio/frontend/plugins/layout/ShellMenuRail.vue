<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'
import type { NavigationItem } from '@zjarlin/navigation/menu'

/**
 * 双栏侧栏的左栏：一级菜单。
 *
 * 只负责「怎么画 + 点了哪一个」，不决定点完发生什么 —— 叶级项跳转、目录项只切右列，
 * 这条策略在 `ShellColumnsSidebar` 里（它同时要维护右列该显示谁）。
 *
 * 左栏不是第二个菜单数据源：`items` 仍是 `std:layout` 页面树装配出的根节点，
 * 显隐早在 `menu.ts` 装配导航时按 `menu.hidden` 过滤完了。
 */
defineProps<{
  items: NavigationItem[]
  /** 当前高亮的一级项：命中路由的那一支，或用户刚点开的那一支。 */
  activeId: string
  label: string
  /** 图标由宿主注入，公共布局不绑定具体图标库。 */
  iconFor: (name?: string) => string | undefined
}>()

const emit = defineEmits<{
  select: [item: NavigationItem]
  contextmenu: [item: NavigationItem, event: MouseEvent]
}>()
</script>

<template>
  <nav class="app-menu-rail" :aria-label="label">
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      class="app-menu-rail__item"
      :class="{ 'is-active': item.id === activeId }"
      :aria-current="item.id === activeId ? 'page' : undefined"
      :title="item.label"
      @click="emit('select', item)"
      @contextmenu="(event: MouseEvent) => emit('contextmenu', item, event)"
    >
      <UiIcon v-if="iconFor(item.icon)" :size="16">
        <Icon :icon="iconFor(item.icon)" />
      </UiIcon>
      <span class="app-menu-rail__label">{{ item.label }}</span>
    </button>
  </nav>
</template>
