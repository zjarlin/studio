<script setup lang="ts">
import { ref } from 'vue'
import type { ScadaResource } from '../../runtime/assets.mjs'
import SymbolLibraryList from './SymbolLibraryList.vue'
import SymbolEditDialog from './SymbolEditDialog.vue'
import SymbolDrawDialog from './SymbolDrawDialog.vue'
import SymbolRecycleDialog from './SymbolRecycleDialog.vue'
import { useSymbolLibrary } from './use-symbol-library'

// 项目图元的唯一入口：列表、导入、在线绘制、编辑和回收站。
// 宿主只提供项目、资产数组与权限禁用态，不再复制保存/校验逻辑。
const props = defineProps<{ projectId: string; assets: ScadaResource[]; disabled?: boolean }>()
const emit = defineEmits<{
  assets: [assets: ScadaResource[]]
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

const fileInput = ref<HTMLInputElement>()
const editDialog = ref<InstanceType<typeof SymbolEditDialog>>()
const {
  form,
  dialogVisible,
  recycleVisible,
  saving,
  recycleBusy,
  recycleError,
  archived,
  archivedTotal,
  archivedPage,
  symbols,
  catalog,
  items,
  drawVisible,
  drawTarget,
  drawDraft,
  chooseFile,
  edit,
  openDraw,
  saveDraft,
  save,
  restoreVersion,
  archive,
  openRecycle,
  loadArchived,
  restore
} = useSymbolLibrary({
  projectId: () => props.projectId,
  assets: () => props.assets,
  disabled: () => Boolean(props.disabled),
  onAssets: (assets) => emit('assets', assets),
  onDirty: (value) => emit('dirty', value),
  onSaving: (value) => emit('saving', value),
  reloadChanges: () => editDialog.value?.reloadChanges()
})
</script>

<template>
  <details class="project-symbols">
    <summary>
      <span class="project-symbols__title">项目图库</span>
      <span class="project-symbols__level">项目级</span>
      <span class="project-symbols__count">{{ symbols.length }}</span>
      <span class="project-symbols__summary-actions"><slot name="summary-actions" /></span>
    </summary>
    <div class="project-symbols__body">
      <div class="project-symbols__actions">
        <ElButton size="small" type="primary" :disabled="disabled || saving" @click="fileInput?.click()"
          >导入图标</ElButton
        >
        <ElButton size="small" :disabled="disabled || saving" @click="openDraw()">绘制图元</ElButton>
        <ElButton size="small" :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
        <input
          ref="fileInput"
          hidden
          type="file"
          accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
          @change="chooseFile"
        />
      </div>
      <SymbolLibraryList
        :items="items"
        :catalog="catalog"
        :disabled="disabled"
        :busy="saving"
        @edit="edit"
        @draw="openDraw"
        @archive="archive"
      />
    </div>
  </details>

  <SymbolEditDialog
    ref="editDialog"
    v-model="dialogVisible"
    :symbol="form"
    :project-id="projectId"
    :assets="assets"
    :disabled="disabled"
    :saving="saving"
    @save="save"
    @restore="restoreVersion"
  />
  <SymbolDrawDialog
    v-model="drawVisible"
    :draft="drawDraft"
    :existing="Boolean(drawTarget)"
    :saving="saving"
    @commit="saveDraft"
  />
  <SymbolRecycleDialog
    v-model="recycleVisible"
    :items="archived"
    :total="archivedTotal"
    :page="archivedPage"
    :busy="recycleBusy"
    :error="recycleError"
    :disabled="disabled"
    :saving="saving"
    @page="loadArchived"
    @restore="restore"
  />
</template>

<style scoped>
.project-symbols {
  flex: 0 0 auto;
  border: 0;
  border-radius: 0;
  padding: 0;
  background: transparent;
}
.project-symbols > summary {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 2px 2px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-text-color-regular);
  list-style: none;
}
.project-symbols > summary::-webkit-details-marker {
  display: none;
}
.project-symbols > summary::before {
  content: '▸';
  color: var(--el-text-color-secondary);
  font-size: 9px;
  flex: 0 0 9px;
}
.project-symbols[open] > summary::before {
  content: '▾';
}
.project-symbols__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-symbols__level {
  flex: 0 0 auto;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 9px;
  font-weight: 400;
}
.project-symbols__count {
  color: var(--el-text-color-secondary);
  font: 9px monospace;
}
.project-symbols__summary-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 400;
}
.project-symbols__body {
  max-height: 180px;
  overflow-y: auto;
  padding: 4px 2px 6px 13px;
}
.project-symbols__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 2px 0 6px;
}
.project-symbols__actions .el-button {
  margin-left: 0;
}
</style>
