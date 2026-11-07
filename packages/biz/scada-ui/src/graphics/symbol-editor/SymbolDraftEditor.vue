<script setup lang="ts">
import { ref, watch } from 'vue'
import SymbolPartsEditor from './SymbolPartsEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 两种编辑方式是同一个「编辑图元」工作台里的模式切换，不是两个入口：
// 部件模式直接改路径/文本，模板模式用带变量的模板重新生成部件。

const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const mode = ref<'parts' | 'template'>('parts')

// 模板生成的图元再次打开时直接落在模板页，避免用户以为模板丢了。
watch(
  () => props.draft,
  (draft) => {
    mode.value = draft.template ? 'template' : 'parts'
  },
  { immediate: true }
)
</script>

<template>
  <ElTabs v-model="mode" class="symbol-draft-tabs">
    <ElTabPane label="部件" name="parts">
      <SymbolPartsEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
    <ElTabPane label="模板" name="template">
      <SymbolTemplateEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
  </ElTabs>
</template>

<style scoped>
.symbol-draft-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}
</style>
