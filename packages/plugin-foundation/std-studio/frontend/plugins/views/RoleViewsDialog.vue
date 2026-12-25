<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiDialog, UiButton, UiAlert, UiSwitch, UiTree } from '@zjarlin/ui-overlay'
import { computed, nextTick, onMounted, ref } from 'vue'
import type { Registry } from '../../kernel/registry'
import type { ViewsService } from './index'
import { pageIdsOf, viewTreeOf, type RoleRef, type ViewTreeNode } from './model'
const props = defineProps<{
  views: ViewsService
  registry: Registry
  role: RoleRef
  onSaved?: () => void
  onClosed?: () => void
}>()
const tree = computed<ViewTreeNode[]>(() =>
  viewTreeOf(Array.from(props.registry.pages.values()), props.views.overrides.value))
const allIds = computed(() => pageIdsOf(tree.value))
const treeRef = ref<{ setCheckedKeys: (keys: string[]) => void; getCheckedKeys: (leafOnly?: boolean) => string[]; getHalfCheckedKeys: () => string[] }>()
const checkedKeys = ref<string[]>([])
const unrestricted = ref(false)
const loading = ref(true)
const saving = ref(false)
const open = ref(true)
const expandAll = ref(true)
const treeKey = ref(0)
const treeNodeAll = ref(false)
function pageIdsChecked(): string[] {
  if (!treeRef.value) return []
  const keys = [...treeRef.value.getCheckedKeys(false), ...treeRef.value.getHalfCheckedKeys()]
  const pages = new Set(allIds.value)
  return keys.filter((key) => pages.has(key))
}
function syncChecked() {
  checkedKeys.value = pageIdsChecked()
  treeNodeAll.value = allIds.value.length > 0 && checkedKeys.value.length === allIds.value.length
}
function setChecked(keys: string[]) {
  checkedKeys.value = [...keys]
  treeNodeAll.value = allIds.value.length > 0 && keys.length === allIds.value.length
  treeRef.value?.setCheckedKeys(keys)
}
function toggleAll(value: boolean | string | number) {
  setChecked(value ? allIds.value : [])
}
async function toggleExpand(value: boolean | string | number) {
  expandAll.value = Boolean(value)
  treeKey.value += 1
  await nextTick()
  treeRef.value?.setCheckedKeys(checkedKeys.value)
}
function close() {
  open.value = false
  props.onClosed?.()
}
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const ids = pageIdsChecked()
    await props.views.saveRoleViews(props.role.code, ids)
    useMessage().success('视图权限已保存')
    props.onSaved?.()
    close()
  } catch (error) {
    useMessage().error(error instanceof Error ? error.message : String(error))
  } finally { saving.value = false }
}
onMounted(async () => {
  try {
    const current = await props.views.roleViews(props.role.code)
    unrestricted.value = current === null
    const selected = current === null ? allIds.value : current
    await nextTick()
    setChecked(selected)
  } catch (error) {
    useMessage().error(error instanceof Error ? error.message : String(error))
  } finally { loading.value = false }
})
</script>
<template>
  <UiDialog :model-value="open" :title="`视图权限 · ${role.name}（${role.code}）`" width="min(720px, 94vw)"
    append-to-body :close-on-click-modal="saving" @update:model-value="(value: boolean) => { if (!value) close() }">
    <UiAlert v-if="unrestricted" type="info" :closable="false" class="mb-3"
      title="该角色尚未单独配置视图权限，默认允许访问全部视图；保存后按勾选结果限制菜单与页面访问。" />
    <div class="flex flex-wrap items-center gap-3 mb-2">
      <span class="text-sm">全选/全不选</span>
      <UiSwitch v-model="treeNodeAll" inline-prompt active-text="是" inactive-text="否" @change="toggleAll" />
      <span class="text-sm">全部展开/折叠</span>
      <UiSwitch v-model="expandAll" inline-prompt active-text="展开" inactive-text="折叠" @change="toggleExpand" />
    </div>
    <div v-loading="loading" class="max-h-420px overflow-auto border rounded p-2">
      <UiTree :key="treeKey" ref="treeRef" :data="tree" node-key="key" show-checkbox :default-expand-all="expandAll"
        :props="{ label: 'name', children: 'children' }" empty-text="暂无可授权的视图" @check="syncChecked" />
    </div>
    <template #footer>
      <UiButton :disabled="loading || saving" @click="close">取消</UiButton>
      <UiButton type="primary" :loading="saving" :disabled="loading" @click="save">确定</UiButton>
    </template>
  </UiDialog>
</template>
