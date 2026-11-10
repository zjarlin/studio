<script setup lang="ts">
import SymbolDraftEditor from '../symbol-editor/SymbolDraftEditor.vue'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'

// 在线绘制/新建项目图元。模板、HTML 与标准 SVG 三种模式共用 SymbolDraftEditor，不另开入口。
// 宽版对话框是为了让模板模式有真正的「左代码右预览」分屏空间。
defineProps<{
  modelValue: boolean
  draft: SymbolDraft | null
  existing: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  commit: [content: Record<string, unknown>]
}>()
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    :title="existing ? '绘制项目图元' : '新建项目图元'"
    width="min(1180px, 96vw)"
    :close-on-click-modal="!saving"
    class="symbol-draw-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-if="draft">
      <!-- 三项元数据同排，把纵向空间留给代码与预览。 -->
      <ElForm label-position="top" :disabled="saving" class="symbol-draw-dialog__meta">
        <ElFormItem label="标识">
          <!-- 新建时自动取下一个 custom_N，已有图元沿用原标识；两者都不允许手输。 -->
          <ElInput v-model="draft.code" disabled maxlength="80" />
        </ElFormItem>
        <ElFormItem label="名称"><ElInput v-model="draft.name" maxlength="80" /></ElFormItem>
        <ElFormItem label="分类"><ElInput v-model="draft.category" maxlength="40" /></ElFormItem>
      </ElForm>
      <SymbolDraftEditor :draft="draft" :disabled="saving" @commit="emit('commit', $event)" />
    </template>
  </ElDialog>
</template>

<style scoped>
.symbol-draw-dialog__meta {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 0.8fr);
  gap: 0 12px;
}
@media (max-width: 720px) {
  .symbol-draw-dialog__meta {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style>
/* 内容永远不超过视口：超高时只滚对话框主体，标题与关闭按钮保持可见。 */
.symbol-draw-dialog .el-dialog__body {
  max-height: calc(100vh - 140px);
  overflow: auto;
}
</style>
