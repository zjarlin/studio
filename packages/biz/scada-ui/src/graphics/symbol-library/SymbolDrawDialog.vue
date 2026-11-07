<script setup lang="ts">
import SymbolDraftEditor from '../symbol-editor/SymbolDraftEditor.vue'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'

// 在线绘制/新建项目图元。模板与部件两种模式共用 SymbolDraftEditor，不另开入口。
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
    width="min(720px, 96vw)"
    :close-on-click-modal="!saving"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-if="draft">
      <ElForm label-position="top" :disabled="saving">
        <ElFormItem label="标识">
          <ElInput v-model="draft.code" :disabled="existing" maxlength="80" />
        </ElFormItem>
        <ElFormItem label="名称"><ElInput v-model="draft.name" maxlength="80" /></ElFormItem>
        <ElFormItem label="分类"><ElInput v-model="draft.category" maxlength="40" /></ElFormItem>
      </ElForm>
      <SymbolDraftEditor :draft="draft" :disabled="saving" @commit="emit('commit', $event)" />
    </template>
  </ElDialog>
</template>
