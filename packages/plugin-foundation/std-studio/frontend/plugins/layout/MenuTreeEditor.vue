<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiDialog, UiButton, UiForm, UiFormItem, UiInput, UiInputNumber, UiSwitch } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import IconSelect from '@zjarlin/ui-icon/icon-select'
import type { Entry } from '../../kernel/registry'
import type { ViewsService } from '../views'
import { menuOverridePatch, menuPathLabel, menuTreeOf, type MenuTreeNode } from './menu-admin'
/**
 * 菜单右键「编辑菜单 / 新建同级 / 新建子菜单」的唯一弹窗。
 *
 * 字段与「视图管理」的编辑弹窗同口径（名称 / 图标 / 排序 / 权限标识 / 导航栏显示），
 * 因为两者写的是同一张 `studio_view` 覆盖表；区别只是入口是菜单树右键而不是表格行。
 */
const props = defineProps<{
  entries: readonly Entry[]
  views: ViewsService
  onSaved?: () => void | Promise<void>
}>()
const visible = ref(false)
const saving = ref(false)
const editing = ref<MenuTreeNode>()
const form = ref({ label: '', icon: '', order: 0, permission: '', visible: true })
const tree = computed(() => menuTreeOf(props.entries, props.views.overrides.value))
const title = computed(() =>
  editing.value ? `编辑菜单 · ${menuPathLabel(tree.value, editing.value.key)}` : '编辑菜单')
function open(node: MenuTreeNode): void {
  editing.value = node
  form.value = {
    label: node.label,
    icon: node.icon,
    order: node.order,
    permission: node.permission,
    visible: node.visible,
  }
  visible.value = true
}
async function save(): Promise<void> {
  const node = editing.value
  if (!node || saving.value) return
  saving.value = true
  try {
    const patch = menuOverridePatch(node, form.value)
    await props.views.saveOverride(patch)
    useMessage().success('菜单已更新')
    visible.value = false
    await props.onSaved?.()
  } catch (error) {
    useMessage().error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}
watch(visible, (value) => {
  if (!value) editing.value = undefined
})
defineExpose({ open })
</script>
<template>
  <UiDialog v-model="visible" :title="title" width="min(560px, 94vw)" append-to-body :close-on-click-modal="!saving">
    <UiForm label-width="96px" @submit.prevent>
      <UiFormItem label="菜单名称" required>
        <UiInput v-model="form.label" maxlength="120" clearable />
      </UiFormItem>
      <UiFormItem label="图标">
        <IconSelect v-model="form.icon" clearable />
      </UiFormItem>
      <UiFormItem label="排序">
        <UiInputNumber v-model="form.order" :step="1" />
      </UiFormItem>
      <UiFormItem label="权限标识">
        <UiInput v-model="form.permission" placeholder="留空表示不单独限制" clearable />
      </UiFormItem>
      <UiFormItem label="导航栏显示">
        <UiSwitch v-model="form.visible" />
      </UiFormItem>
    </UiForm>
    <template #footer>
      <UiButton :disabled="saving" @click="visible = false">取 消</UiButton>
      <UiButton type="primary" :loading="saving" @click="save">确 定</UiButton>
    </template>
  </UiDialog>
</template>
