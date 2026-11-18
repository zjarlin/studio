<script setup lang="ts">
import { ref } from 'vue'
import type { NavigationItem } from '@ui-kit/components/NavigationMenu'
import SidebarContextMenu from './SidebarContextMenu.vue'
import { useSidebarMenuAdmin } from './useSidebarMenuAdmin'
import MenuForm from '../../views/system/menu/MenuForm.vue'

/**
 * 侧栏右键管理层的唯一装配点：右键弹层 + 视图管理同一张表单。
 *
 * 本组件、状态、权限与命令键都归 system-user 页面包；
 * 宿主只需注入「保存后重取导航树」回调。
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
