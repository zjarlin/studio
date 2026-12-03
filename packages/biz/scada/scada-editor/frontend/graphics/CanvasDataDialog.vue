<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n';
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs';
import type { EventPayload, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types';
import { ElButton } from 'element-plus';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{ node: SymbolNodeView; data?: Record<string, unknown> }>()
const emit = defineEmits<{ event: [event: EventPayload] }>()
const { t } = useI18n()
// `el-button` 的组件实例，不是原生按钮：焦点要落在它内部的 `<button>` 上。
const closeButton = ref<InstanceType<typeof ElButton>>()
const closeElement = () => closeButton.value?.$el as HTMLElement | undefined
let previousFocus: HTMLElement | null = null
const reading = computed(() => props.data?.reading as DrawingReading | undefined)
const rows = computed<Record<string, unknown>[]>(() => {
    const value = reading.value?.variables?.rows ?? reading.value?.value
    if (Array.isArray(value)) { return value.map((row) => row && typeof row === 'object' ? row : { value: row }) }
    return value && typeof value === 'object' ? [value as Record<string, unknown>] : []
})
const columns = computed(() => [...new Set(rows.value.flatMap(Object.keys))].slice(0, 12))
const total = computed(() => Number(reading.value?.variables?.total ?? rows.value.length))
const isHistory = computed(() => props.data?.history === true)
const paths = computed(() => {
    if (!isHistory.value) { return [] }
    const good = (row: Record<string, unknown>) => ['good', 'ok', 'normal'].includes(String(row.quality).toLowerCase()) && typeof row.value === 'number' && Number.isFinite(row.timestamp)
    const valid = rows.value.filter(good)
    if (!valid.length) { return [] }
    const start = Math.min(...valid.map((row) => Number(row.timestamp)))
    const duration = Math.max(1, Math.max(...valid.map((row) => Number(row.timestamp))) - start)
    const low = Math.min(...valid.map((row) => Number(row.value)))
    const range = Math.max(1, Math.max(...valid.map((row) => Number(row.value))) - low)
    const result: string[] = []
    let segment = ''
    for (const row of rows.value) {
        if (!good(row)) { if (segment) { result.push(segment) }; segment = ''; continue }
        const x = 10 + (Number(row.timestamp) - start) / duration * 680
        const y = 150 - (Number(row.value) - low) / range * 140
        segment += `${segment ? ' L' : 'M'}${x},${y}`
    }
    if (segment) { result.push(segment) }
    return result
})
function columnLabel(key: string) {
    const labels = { timestamp: 'bindingTime', sampledAt: 'bindingCollectedAt', value: 'bindingValue', quality: 'bindingQuality' } as Record<string, string>
    if (isHistory.value && labels[key]) { return t('scada.' + labels[key]) }
    const metadata = reading.value?.variables?.columns as { key: string; label: string }[] | undefined
    return metadata?.find((field) => field.key === key)?.label ?? key
}
function close() { emit('event', { type: 'CLICK', value: 'close' }) }
function sampleTime(value: unknown) { return new Date(typeof value === 'number' ? value : String(value)).toLocaleString() }
function display(value: unknown) { return value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value) }
onMounted(async () => {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    closeElement()?.focus()
})
onBeforeUnmount(() => { if (previousFocus?.isConnected) { previousFocus.focus() } })
</script>

<template>
    <div class="canvas-data-overlay" @pointerdown.stop @wheel.stop @keydown.esc.stop.prevent="close"
        @keydown.tab.stop.prevent="closeElement()?.focus()" @click.stop>
        <section role="dialog" aria-modal="true" :aria-label="t('scada.bindingDetail')" class="canvas-data-panel"
            data-testid="runtime-data-dialog">
            <header>
                <strong>{{ node.label || t('scada.bindingDetail') }}</strong>
                <!-- 关闭按钮与弹窗里其它控件一样用组件库。不给 `text` / `link` 变体：
                     文字按钮在深色浮层的强调色底上只剩一个几乎看不见的叉，作者得眯眼找。
                     常规小按钮自带 `--el-*` 边框与填充（本文件的浮层根节点已映射到 `--scada-*`）。 -->
                <ElButton ref="closeButton" size="small" :aria-label="t('scada.close')"
                    :title="t('scada.close')" @click="close">×</ElButton>
            </header>
            <div class="canvas-data-body">
                <p v-if="reading?.status !== 'good'" role="status">{{ reading?.status === 'bad' ?
                    t('scada.bindingFailure') : t('scada.bindingNoData') }} · {{ reading?.status }}<span
                        v-if="reading?.quality"> · {{ reading.quality }}</span></p>
                <template v-else>
                    <p v-if="!Array.isArray(reading.value)" class="canvas-data-value">{{ reading.text ||
                        display(reading.value) }}</p>
                    <svg v-if="isHistory && paths.length" viewBox="0 0 700 170" role="img"
                        :aria-label="t('scada.bindingHistory')">
                        <path d="M10 10V150H690" stroke="var(--scada-border, #2c4054)" fill="none" />
                        <path v-for="(path, index) in paths" :key="index" :d="path" stroke="var(--scada-accent, #38bdf8)" fill="none"
                            stroke-width="2" />
                    </svg>
                    <p v-if="rows.length">{{ t('scada.bindingTruncated', { count: rows.length, total }) }}</p>
                    <table v-if="rows.length">
                        <thead>
                            <tr>
                                <th v-for="column in columns" :key="column">{{ columnLabel(column) }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="(row, index) in rows" :key="index">
                                <td v-for="column in columns" :key="column">{{ isHistory && (column === 'timestamp' ||
                                    column === 'sampledAt') ? sampleTime(row[column]) : display(row[column]) }}</td>
                            </tr>
                        </tbody>
                    </table>
                    <p v-else-if="Array.isArray(reading.value)">{{ t('scada.bindingNoData') }}</p>
                </template>
            </div>
        </section>
    </div>
</template>

<style scoped>
/* 画布内的数据浮层。
   取色走 --scada-* 令牌，并带上深色基线兜底：这层浮层挂在画布组件层里，
   正常路径下 `IndustrialLibrary` 已经加载了全局主题（令牌有值），但独立挂载
   （夹具、组件文档、宿主只嵌 DrawingCanvas）时拿不到令牌，不留兜底就会变成一片透明。
   兜底的取值就是主题里的深色基线，所以两条路径外观一致。
   控件一律来自组件库，所以这里不写 `button` / `input` 这类「类型」选择器：
   `.canvas-data-panel button` 的优先级高于 `.el-button`，会把 el-button 的
   背景、边框、内边距整片盖回去——关闭按钮看起来就像一块原生方块。 */
.canvas-data-overlay {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 24px;
    background: var(--scada-scrim, #020b16b3);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--scada-text, #dce8f3);
}

.canvas-data-panel {
    width: min(900px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--scada-bg-panel, #132131);
    border: 1px solid var(--scada-accent, #38bdf8);
    border-radius: 10px;
    box-shadow: 0 16px 48px var(--scada-shadow-strong, #0008);
}

/* 浮层顶部条与面板同宽，关闭按钮只占右上角一格：用 flex 排布，不给按钮写皮肤。 */
.canvas-data-panel > header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 12px 18px;
    background: var(--scada-bg-accent, #16405a);
}

.canvas-data-body {
    overflow: auto;
    padding: 18px;
}

.canvas-data-value {
    color: var(--scada-text-accent, #75d5ff);
    font-size: 24px;
}

svg {
    display: block;
    width: 100%;
    max-height: 200px;
}

table {
    border-collapse: collapse;
    width: 100%;
    font-size: 12px;
}

th,
td {
    border-bottom: 1px solid var(--scada-border, #2c4054);
    padding: 8px;
    text-align: left;
    overflow-wrap: anywhere;
    max-width: 280px;
}

th {
    background: var(--scada-bg-inset, #0f1d2b);
}
</style>
