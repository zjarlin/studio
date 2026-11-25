<script setup lang="ts">
import type { SymbolPart } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { computed, ref, watch } from 'vue'
import SymbolParts from '../SymbolParts.vue'
import { chartPreview, emptyChartSpec, symbolContentFromChart } from './chart-symbol-model.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types.ts'

// 「图表」页：只填图表类型 + 展示参数 + 示例数据，几何由画布内核统一生成。
// 运行态把示例数据换成接口取值（图元绑定 → 接口取值），同一个图元就能画出实时趋势。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()

const KINDS = [
    { value: 'LINE', label: '折线 / 趋势' },
    { value: 'BAR', label: '柱状' },
    { value: 'PIE', label: '饼图' },
    { value: 'GAUGE', label: '仪表' },
    { value: 'RADAR', label: '雷达' }
] as const

const kind = ref<(typeof KINDS)[number]['value']>('LINE')
const label = ref('')
const unit = ref('')
const decimals = ref(1)
const min = ref<number | undefined>()
const max = ref<number | undefined>()
const dataText = ref('')
const parts = ref<SymbolPart[]>([])
const error = ref('')
let debounce: ReturnType<typeof setTimeout> | undefined

function spec() {
    return {
        kind: kind.value,
        label: label.value.trim() || undefined,
        unit: unit.value.trim() || undefined,
        decimals: Number(decimals.value) || 0,
        min: min.value === undefined || min.value === null ? undefined : Number(min.value),
        max: max.value === undefined || max.value === null ? undefined : Number(max.value),
        data: JSON.parse(dataText.value || '[]')
    }
}

function render() {
    try {
        const result = chartPreview(spec(), props.draft.width, props.draft.height)
        parts.value = result
        error.value = ''
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}

function applyPreset(value: (typeof KINDS)[number]['value']) {
    const preset = emptyChartSpec(value)
    kind.value = value
    label.value = preset.label ?? ''
    unit.value = preset.unit ?? ''
    decimals.value = preset.decimals ?? 1
    min.value = preset.min
    max.value = preset.max
    dataText.value = JSON.stringify(preset.data ?? [], null, 2)
    render()
}

watch(
    () => props.draft,
    (draft) => {
        const chart = draft.chart as Record<string, unknown> | undefined
        if (chart && typeof chart === 'object') {
            kind.value = (chart.kind as typeof kind.value) ?? 'LINE'
            label.value = String(chart.label ?? '')
            unit.value = String(chart.unit ?? '')
            decimals.value = Number(chart.decimals ?? 1)
            min.value = chart.min === undefined ? undefined : Number(chart.min)
            max.value = chart.max === undefined ? undefined : Number(chart.max)
            dataText.value = JSON.stringify(chart.data ?? [], null, 2)
            render()
            return
        }
        applyPreset('LINE')
    },
    { immediate: true }
)

watch([kind, label, unit, decimals, min, max, dataText], () => {
    clearTimeout(debounce)
    debounce = setTimeout(render, 200)
})

const sizeText = computed(() => `${props.draft.width} × ${props.draft.height}`)

/** 交给宿主对话框统一保存：声明或数据不合法时直接抛，由保存处显示错误。 */
function collect() {
    return symbolContentFromChart({
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        spec: spec()
    })
}

defineExpose({ collect })
</script>

<template>
    <div class="chart-editor">
        <div class="chart-editor__preview">
            <SymbolParts :parts="parts" :width="draft.width" :height="draft.height" />
            <p class="chart-editor__size">{{ sizeText }} · {{ parts.length }} 个部件</p>
        </div>
        <div class="chart-editor__form">
            <label>
                图表类型
                <select v-model="kind" :disabled="disabled" @change="applyPreset(kind)">
                    <option v-for="item in KINDS" :key="item.value" :value="item.value">{{ item.label }}</option>
                </select>
            </label>
            <label>
                标题
                <input v-model="label" :disabled="disabled" maxlength="80" placeholder="例如：出口压力趋势" />
            </label>
            <label>
                单位
                <input v-model="unit" :disabled="disabled" maxlength="24" placeholder="例如：MPa" />
            </label>
            <label>
                小数位
                <input v-model.number="decimals" type="number" min="0" max="6" :disabled="disabled" />
            </label>
            <label v-if="kind === 'GAUGE'">
                最小值
                <input v-model.number="min" type="number" :disabled="disabled" />
            </label>
            <label v-if="kind === 'GAUGE'">
                最大值
                <input v-model.number="max" type="number" :disabled="disabled" />
            </label>
            <label class="chart-editor__wide">
                示例数据（JSON：数值数组或 {label,value} / {x,y} 列表）
                <textarea v-model="dataText" rows="7" :disabled="disabled" spellcheck="false" />
            </label>
            <p v-if="error" class="chart-editor__error" role="alert">{{ error }}</p>
            <p class="chart-editor__hint">
                示例数据只用于设计态预览。运行态在画面里给图元绑定「接口取值」，用接口返回的数组重画同一个图表。
            </p>
        </div>
    </div>
</template>

<style scoped>
.chart-editor {
    display: grid;
    grid-template-columns: minmax(160px, 220px) minmax(0, 1fr);
    gap: 14px;
    align-items: start;
}

.chart-editor__preview {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    padding: 10px;
    border: 1px solid var(--el-border-color-light);
    border-radius: 6px;
}

.chart-editor__size {
    margin: 0;
    font-size: 11px;
    color: var(--el-text-color-secondary);
}

.chart-editor__form {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.chart-editor__form label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    min-width: 120px;
}

.chart-editor__wide {
    flex: 1 1 100%;
}

.chart-editor__form input,
.chart-editor__form select,
.chart-editor__form textarea {
    padding: 6px 8px;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-fill-color-blank);
    color: inherit;
    font: inherit;
}

.chart-editor__form textarea {
    font-family: ui-monospace, monospace;
    font-size: 12px;
    resize: vertical;
}

.chart-editor__error {
    flex: 1 1 100%;
    margin: 0;
    color: var(--el-color-danger);
    font-size: 12px;
}

.chart-editor__hint {
    flex: 1 1 100%;
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 1.6;
}

.chart-editor__actions {
    flex: 1 1 100%;
    display: flex;
    justify-content: flex-end;
}
</style>
