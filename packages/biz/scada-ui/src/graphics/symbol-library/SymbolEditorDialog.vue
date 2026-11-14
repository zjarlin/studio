<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import AssetChanges from '../asset-history/AssetChanges.vue'
import { getGlobalSymbolChanges } from '../../api/scadaApi'
import AssetReferences from '../asset-history/AssetReferences.vue'
import SymbolDraftEditor from '../symbol-editor/SymbolDraftEditor.vue'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'
import type { ScadaResource } from '../../runtime/assets.mjs'
import type { SymbolDraftForm } from './symbol-library-types'

// 全局图元的唯一编辑入口：元数据、绘制（静态/模板/HTML/图表/组件/SVG）和引用历史同在一个对话框。
// 之前「编辑」只改名称、「绘制」另开一个窗口，同一份图元要在两个弹窗之间来回；现在一次保存。
const props = defineProps<{
  modelValue: boolean
  form: SymbolDraftForm
  draft: SymbolDraft | null
  assets: ScadaResource[]
  disabled?: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [content: Record<string, unknown>]
  restore: [changeId: string]
}>()

const editor = ref<InstanceType<typeof SymbolDraftEditor>>()
const changes = ref<InstanceType<typeof AssetChanges>>()
// 引用与变更历史默认收起：编辑图元时先给几何空间，需要时再展开。
const detail = ref<HTMLDetailsElement>()
const title = computed(() => (props.form.id ? '编辑全局图元' : '新建全局图元'))
const existing = computed(() => Boolean(props.form.id))

// 换一份图元（新建 / 另一张）时收起历史，避免先看到上一个图元的变更记录。
watch(
  () => props.form.id,
  () => {
    if (detail.value) detail.value.open = false
  }
)

defineExpose({
  reloadChanges: () => changes.value?.reload()
})

function save() {
  if (props.disabled || props.saving) return
  let content: Record<string, unknown>
  try {
    content = editor.value?.collect() ?? {}
  } catch (cause) {
    // 各模式面板只把解析错误画在源码下方，保存时再补一条提示，避免「点了没反应」。
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    return
  }
  emit('save', content)
}
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    :title="title"
    width="min(1180px, 96vw)"
    :close-on-click-modal="!saving"
    class="symbol-editor-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <ElForm label-position="top" :disabled="disabled || saving" class="symbol-editor-dialog__meta">
      <ElFormItem label="标识">
        <!-- 标识由共享图库自动分配并保持唯一，新建与编辑都不接受手输。 -->
        <ElInput v-model="form.code" disabled maxlength="80" />
      </ElFormItem>
      <ElFormItem label="名称"><ElInput v-model="form.name" maxlength="80" /></ElFormItem>
      <ElFormItem label="分类"><ElInput v-model="form.category" maxlength="40" /></ElFormItem>
    </ElForm>

    <SymbolDraftEditor
      v-if="draft"
      ref="editor"
      :draft="draft"
      :disabled="disabled || saving"
    />

    <details v-if="existing" ref="detail" class="symbol-editor-dialog__detail">
      <summary>引用与变更历史</summary>
      <div class="symbol-editor-dialog__detail-body">
        <AssetReferences :assets="assets" :asset-id="form.id" :disabled="true" />
        <AssetChanges
          ref="changes"
          :asset-id="form.id"
          :load-changes="getGlobalSymbolChanges"
          :current-revision="form.revision"
          :disabled="disabled || saving"
          @restore="emit('restore', $event)"
        />
      </div>
    </details>

    <template #footer>
      <ElButton :disabled="saving" @click="emit('update:modelValue', false)">取消</ElButton>
      <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.symbol-editor-dialog__meta {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 0.8fr);
  gap: 0 12px;
}
.symbol-editor-dialog__detail {
  margin-top: 10px;
  border-top: 1px solid var(--el-border-color);
  padding-top: 8px;
}
.symbol-editor-dialog__detail > summary {
  cursor: pointer;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  list-style: none;
}
.symbol-editor-dialog__detail > summary::-webkit-details-marker {
  display: none;
}
.symbol-editor-dialog__detail > summary::before {
  content: '▸';
  margin-right: 4px;
  font-size: 9px;
}
.symbol-editor-dialog__detail[open] > summary::before {
  content: '▾';
}
.symbol-editor-dialog__detail-body {
  margin-top: 8px;
}
@media (max-width: 720px) {
  .symbol-editor-dialog__meta {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style>
/* 内容永远不超过视口：超高时只滚对话框主体，标题与保存按钮保持可见。 */
.symbol-editor-dialog .el-dialog__body {
  max-height: calc(100vh - 190px);
  overflow: auto;
}
</style>
