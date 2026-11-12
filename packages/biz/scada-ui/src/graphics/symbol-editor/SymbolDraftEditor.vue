<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SymbolChartEditor from './SymbolChartEditor.vue'
import SymbolComponentEditor from './SymbolComponentEditor.vue'
import SymbolHtmlEditor from './SymbolHtmlEditor.vue'
import SymbolStaticEditor from './SymbolStaticEditor.vue'
import SymbolSvgEditor from './SymbolSvgEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 图元的六种编辑方式是同一份草稿上的模式切换，不是六个入口。
// 保存按钮只在宿主对话框里有一个：这里只负责把当前模式的内容收集出来。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()

type Mode = 'static' | 'template' | 'html' | 'chart' | 'component' | 'svg'

const mode = ref<Mode>('static')
const staticEditor = ref<InstanceType<typeof SymbolStaticEditor>>()
const templateEditor = ref<InstanceType<typeof SymbolTemplateEditor>>()
const htmlEditor = ref<InstanceType<typeof SymbolHtmlEditor>>()
const chartEditor = ref<InstanceType<typeof SymbolChartEditor>>()
const componentEditor = ref<InstanceType<typeof SymbolComponentEditor>>()
const svgEditor = ref<InstanceType<typeof SymbolSvgEditor>>()

// 按草稿来源落到对应页，避免用户以为自己的配方丢了；空草稿与纯部件图元落在静态页。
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
              : 'static'
  },
  { immediate: true }
)

const active = computed(
  () =>
    ({
      static: staticEditor,
      template: templateEditor,
      html: htmlEditor,
      chart: chartEditor,
      component: componentEditor,
      svg: svgEditor
    })[mode.value]
)

/** 收集当前模式的可落库内容；解析失败原样抛出，由对话框显示错误。 */
function collect(): Record<string, unknown> {
  const editor = active.value?.value
  if (!editor) throw new Error('编辑器尚未就绪，请稍后重试')
  return editor.collect()
}

defineExpose({ collect })
</script>

<template>
  <!-- 只有当前模式挂载：模板 / HTML / SVG 三页各自带一个 Monaco 与 worker，
       六个页签全量渲染会让每次打开编辑都启动三份编辑器，还会在控制台抛 worker 报错。 -->
  <ElTabs v-model="mode" class="symbol-draft-tabs">
    <ElTabPane label="静态" name="static" lazy>
      <SymbolStaticEditor ref="staticEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
    <ElTabPane label="模板" name="template" lazy>
      <SymbolTemplateEditor ref="templateEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
    <ElTabPane label="HTML" name="html" lazy>
      <SymbolHtmlEditor ref="htmlEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
    <ElTabPane label="图表" name="chart" lazy>
      <SymbolChartEditor ref="chartEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
    <ElTabPane label="组件" name="component" lazy>
      <SymbolComponentEditor ref="componentEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
    <ElTabPane label="SVG（AI）" name="svg" lazy>
      <SymbolSvgEditor ref="svgEditor" :draft="draft" :disabled="disabled" />
    </ElTabPane>
  </ElTabs>
</template>

<style scoped>
.symbol-draft-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}
</style>
