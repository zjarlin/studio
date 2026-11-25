<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SymbolChartEditor from './SymbolChartEditor.vue'
import SymbolComponentEditor from './SymbolComponentEditor.vue'
import SymbolHtmlEditor from './SymbolHtmlEditor.vue'
import SymbolStaticEditor from './SymbolStaticEditor.vue'
import SymbolTemplateEditor from './SymbolTemplateEditor.vue'
import type { SymbolDraft as Draft, SymbolDraftMode as DraftMode } from './symbol-draft-types.ts'

// 图元的五种编辑方式是同一份草稿上的模式切换，不是五个入口。
// 保存按钮只在宿主对话框里有一个：这里只负责把当前模式的内容收集出来。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()

const mode = ref<DraftMode>('static')
const staticEditor = ref<InstanceType<typeof SymbolStaticEditor>>()
const templateEditor = ref<InstanceType<typeof SymbolTemplateEditor>>()
const htmlEditor = ref<InstanceType<typeof SymbolHtmlEditor>>()
const chartEditor = ref<InstanceType<typeof SymbolChartEditor>>()
const componentEditor = ref<InstanceType<typeof SymbolComponentEditor>>()

// 按草稿来源落到对应页，避免用户以为自己的配方丢了；空草稿与纯部件图元落在静态页。
watch(
    () => props.draft,
    (draft) => {
        mode.value = draft.component
            ? 'component'
            : draft.chart
                ? 'chart'
                : draft.svg
                    ? 'html'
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
            component: componentEditor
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
    <!-- 编辑器按需挂载，源码页统一识别 HTML / SVG / Vue。 -->
    <ElTabs v-model="mode" class="symbol-draft-tabs">
        <ElTabPane label="静态" name="static" lazy>
            <SymbolStaticEditor ref="staticEditor" :draft="draft" :disabled="disabled" />
        </ElTabPane>
        <ElTabPane label="模板" name="template" lazy>
            <SymbolTemplateEditor ref="templateEditor" :draft="draft" :disabled="disabled" />
        </ElTabPane>
        <ElTabPane label="源码（HTML / SVG / Vue）" name="html" lazy>
            <SymbolHtmlEditor ref="htmlEditor" :draft="draft" :disabled="disabled" />
        </ElTabPane>
        <ElTabPane label="图表" name="chart" lazy>
            <SymbolChartEditor ref="chartEditor" :draft="draft" :disabled="disabled" />
        </ElTabPane>
        <ElTabPane label="组件" name="component" lazy>
            <SymbolComponentEditor ref="componentEditor" :draft="draft" :disabled="disabled" />
        </ElTabPane>
    </ElTabs>
</template>

<style scoped>
.symbol-draft-tabs :deep(.el-tabs__header) {
    margin-bottom: 8px;
}
</style>
