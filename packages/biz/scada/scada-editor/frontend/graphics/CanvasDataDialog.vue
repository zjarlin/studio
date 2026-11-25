<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n';
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs';
import type { EventPayload, SymbolNodeView } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{ node: SymbolNodeView; data?: Record<string, unknown> }>()
const emit = defineEmits<{ event: [event: EventPayload] }>()
const { t } = useI18n()
const closeButton = ref<HTMLButtonElement>()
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
    closeButton.value?.focus()
})
onBeforeUnmount(() => { if (previousFocus?.isConnected) { previousFocus.focus() } })
</script>

<template>
    <div class="canvas-data-overlay" @pointerdown.stop @wheel.stop @keydown.esc.stop.prevent="close"
        @keydown.tab.stop.prevent="closeButton?.focus()" @click.stop>
        <section role="dialog" aria-modal="true" :aria-label="t('scada.bindingDetail')" class="canvas-data-panel"
            data-testid="runtime-data-dialog">
            <header><strong>{{ node.label || t('scada.bindingDetail') }}</strong><button ref="closeButton" type="button"
                    :aria-label="t('scada.close')" @click="close">×</button></header>
            <div class="canvas-data-body">
                <p v-if="reading?.status !== 'good'" role="status">{{ reading?.status === 'bad' ?
                    t('scada.bindingFailure') : t('scada.bindingNoData') }} · {{ reading?.status }}<span
                        v-if="reading?.quality"> · {{ reading.quality }}</span></p>
                <template v-else>
                    <p v-if="!Array.isArray(reading.value)" class="canvas-data-value">{{ reading.text ||
                        display(reading.value) }}</p>
                    <svg v-if="isHistory && paths.length" viewBox="0 0 700 170" role="img"
                        :aria-label="t('scada.bindingHistory')">
                        <path d="M10 10V150H690" stroke="#315672" fill="none" />
                        <path v-for="(path, index) in paths" :key="index" :d="path" stroke="#38bdf8" fill="none"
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
.canvas-data-overlay {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 24px;
    background: rgb(0 8 20 / 65%);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #dce8f3;
}

.canvas-data-panel {
    width: min(900px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: #0f2032;
    border: 1px solid #38bdf8;
    border-radius: 10px;
    box-shadow: 0 16px 48px #0008;
}

header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 12px 18px;
    background: #123352;
}

button {
    color: #dce8f3;
    background: #142c42;
    border: 1px solid #315672;
    border-radius: 4px;
    padding: 4px 12px;
    cursor: pointer;
}

.canvas-data-body {
    overflow: auto;
    padding: 18px;
}

.canvas-data-value {
    color: #7dd3fc;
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
    border-bottom: 1px solid #315672;
    padding: 8px;
    text-align: left;
    overflow-wrap: anywhere;
    max-width: 280px;
}

th {
    background: #142c42;
}
</style>
