<script setup lang="ts">
import { ref, watch } from 'vue'
import SymbolChartEditor from './SymbolChartEditor.vue'
import SymbolComponentEditor from './SymbolComponentEditor.vue'
import SymbolHtmlEditor from './SymbolHtmlEditor.vue'
import SymbolSvgEditor from './SymbolSvgEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 五种编辑方式是同一个「编辑图元」工作台里的模式切换，不是五个入口：
// SVG 模式粘贴标准 SVG（AI 生成入口，新建时默认落在这里），
// 模板模式用本项目模板生成部件，HTML 模式用 HTML+CSS 排版截图元，
// 图表模式选类型 + 填示例数据，运行态换成接口取值重画同一张图，
// 组件模式直接挂宿主注册的 Vue 组件（需要响应式/动画/复杂交互时用）。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const mode = ref<'template' | 'html' | 'svg' | 'chart' | 'component'>('template')

// 按草稿来源落到对应页，避免用户以为自己的配方丢了；空白草稿默认标准 SVG。
watch(
  () => props.draft,
  (draft) => {
    mode.value = draft.component
      ? 'component'
      : draft.chart
      ? 'chart'
      : draft.svg
        ? 'svg'
        : draft.html
          ? 'html'
          : draft.template
            ? 'template'
            : 'svg'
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
    <ElTabPane label="图表" name="chart">
      <SymbolChartEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
    </ElTabPane>
    <ElTabPane label="组件" name="component">
      <SymbolComponentEditor :draft="draft" :disabled="disabled" @commit="emit('commit', $event)" />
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
