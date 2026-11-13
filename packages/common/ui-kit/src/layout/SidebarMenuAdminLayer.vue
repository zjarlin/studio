<script setup lang="ts">
import { ref } from 'vue'
import type { NavigationItem } from '@ui-kit/components/NavigationMenu'
import {
  SidebarContextMenu,
  useSidebarMenuAdmin
} from '@studio/system/system-user/src/components/sidebar-menu-admin'
import MenuForm from '@zjarlin/system-user-ui/src/views/system/menu/MenuForm.vue'

/**
 * 侧栏右键管理层的唯一装配点：右键弹层 + 菜单管理同一张表单。
 *
 * 共享件（studio/packages/system/system-user）只负责状态、权限与命令键；
 * 这个壳把两件宿主专属的事注入进去：打开菜单表单、保存后重取导航树。
 */
const props = defineProps<{ onSaved: () => void | Promise<void> }>()

const menuFormRef = ref<{ open: (type: string, id?: number, parentId?: number) => void }>()
const { visible, x, y, items, open, close, handleSelect, handleSaved } = useSidebarMenuAdmin({
  onEditMenu: (menuId) => menuFormRef.value?.open('update', menuId),
  onCreateMenu: (parentId) => menuFormRef.value?.open('create', undefined, parentId),
  onSaved: () => props.onSaved()
})

defineExpose({ open: (item: NavigationItem, event: MouseEvent) => open(item, event) })
</script>

<template>
  <SidebarContextMenu
    :visible="visible"
    :x="x"
    :y="y"
    :items="items"
    @select="handleSelect"
    @close="close"
  />
  <MenuForm ref="menuFormRef" @success="handleSaved" />
</template>
