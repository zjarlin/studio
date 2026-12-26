<script setup lang="ts">
import { ref } from 'vue'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import { ContextMenu } from '@zjarlin/ui-overlay/context-menu'
import { useSidebarMenuAdmin } from './useSidebarMenuAdmin'
import MenuForm from '../../views/system/menu/MenuForm.vue'
import MenuGroupDialog from './MenuGroupDialog.vue'

/**
 * 侧栏右键管理层的唯一装配点：通用右键弹层 + 视图管理同一张表单。
 *
 * 拆成三层的理由：弹层定位属于 `@zjarlin/ui-overlay/context-menu`（不认识菜单），
 * 菜单权限与命令键属于本组件（系统菜单域），表单属于视图管理页面。
 * 三层各自可替换，不需要为了改一层而复制另外两层。
 */
const props = defineProps<{ onSaved: () => void | Promise<void> }>()

const menuFormRef = ref<InstanceType<typeof MenuForm>>()
const menuGroupRef = ref<InstanceType<typeof MenuGroupDialog>>()
const { visible, x, y, items, open, close, handleSelect, handleSaved } = useSidebarMenuAdmin({
  onEditMenu: (target) => target.runtimeResource
    ? menuFormRef.value?.openResource(target.runtimeResource, target.label)
    : menuFormRef.value?.open('update', target.menuId),
  onGroupMenu: (target) => menuGroupRef.value?.open(target),
  onCreateMenu: (parentId) => menuFormRef.value?.open('create', undefined, parentId),
  onSaved: () => props.onSaved()
})

defineExpose({ open: (item: NavigationItem, event: MouseEvent) => open(item, event) })
</script>

<template>
  <ContextMenu
    :visible="visible"
    :x="x"
    :y="y"
    :items="items"
    @select="handleSelect"
    @close="close"
  />
  <MenuForm ref="menuFormRef" @success="handleSaved" />
  <MenuGroupDialog ref="menuGroupRef" @success="handleSaved" />
</template>
