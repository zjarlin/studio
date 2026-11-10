<script setup lang="ts">
import { ref, watch } from 'vue'
import SymbolHtmlEditor from './SymbolHtmlEditor.vue'
import SymbolSvgEditor from './SymbolSvgEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 三种编辑方式是同一个「编辑图元」工作台里的模式切换，不是三个入口：
// SVG 模式粘贴标准 SVG（AI 生成入口，新建时默认落在这里），
// 模板模式用本项目模板生成部件，HTML 模式用 HTML+CSS 排版截图元。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const mode = ref<'template' | 'html' | 'svg'>('template')

// 按草稿来源落到对应页，避免用户以为自己的配方丢了；空白草稿默认标准 SVG。
watch(
  () => props.draft,
  (draft) => {
    mode.value = draft.svg ? 'svg' : draft.html ? 'html' : draft.template ? 'template' : 'svg'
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
    <ElTabPane label="SVG（AI）" name="svg">
      <SymbolSvgEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
  </ElTabs>
</template>

<style scoped>
.symbol-draft-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}
</style>
