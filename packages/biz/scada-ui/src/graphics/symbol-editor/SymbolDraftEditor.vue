<script setup lang="ts">
import { ref, watch } from 'vue'
import SymbolHtmlEditor from './SymbolHtmlEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 两种编辑方式是同一个「编辑图元」工作台里的模式切换，不是两个入口：
// 模板模式用 SVG 模板生成部件，HTML 模式用 HTML+CSS 排版截图元。

const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const mode = ref<'template' | 'html'>('template')

// 模板 / HTML 生成的图元再次打开时直接落在对应页，避免用户以为配方丢了。
watch(
  () => props.draft,
  (draft) => {
    mode.value = draft.html ? 'html' : 'template'
  },
  { immediate: true }
)
</script>

<template>
  <ElTabs v-model="mode" class="symbol-draft-tabs">
    <ElTabPane label="模板" name="template">
      <SymbolTemplateEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
    <ElTabPane label="HTML" name="html">
      <SymbolHtmlEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
  </ElTabs>
</template>

<style scoped>
.symbol-draft-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}
</style>
