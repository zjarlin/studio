<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { EChartsOption } from 'echarts'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ScadaRuntimeService, type VariableHistoryRow } from '../../shared/index.ts'
import {
    alarmThresholds,
    resolveEngineeringDomain
} from '../capabilities/trend/trend.mjs'
import Echart from '../components/Echart.vue'

const props = defineProps<{
    assetId: string
    /** 位号工程属性与告警限：量程用作固定 y 轴，告警限画阈值线。 */
    engineering?: { rangeMin?: number; rangeMax?: number } | null
    alarm?: { hihi?: number; hi?: number; lo?: number; lolo?: number } | null
}>()
const { t } = useI18n()
const runtimeService = useService(ScadaRuntimeService)
const route = useRoute()
const router = useRouter()
const loading = ref(false)
const error = ref('')
const rows = ref<VariableHistoryRow[]>([])
const total = ref(0)
const page = computed(() =>
    Math.floor(Math.max(1, Math.min(100000, Number(route.query.historyPage) || 1)))
)
const hours = computed(() =>
    [1, 24, 168].includes(Number(route.query.historyHours)) ? Number(route.query.historyHours) : 1
)
const openedAt = Date.now()
const until = computed(() => {
    const value = Number(route.query.historyTo)
    return Number.isSafeInteger(value) && value > 0 ? value : openedAt
})
let sequence = 0
let disposed = false
const numeric = computed(() => rows.value.some((row) => typeof row.value === 'number'))
const points = computed(() =>
    [...rows.value]
        .reverse()
        .map((row) => ({
            t: row.recordedAt,
            v: row.quality === 'GOOD' && typeof row.value === 'number' ? row.value : null
        }))
)
// 量程优先作为固定 y 轴；没有量程时按本页数据自动缩放。
const domain = computed(() => {
    const values = points.value.flatMap((point) => (point.v === null ? [] : [point.v]))
    const auto = values.length
        ? { min: Math.min(...values), max: Math.max(...values) }
        : { min: 0, max: 1 }
    return resolveEngineeringDomain(auto, props.engineering)
})
const thresholds = computed(() => alarmThresholds(props.alarm))
const chart = computed<EChartsOption>(() => ({
    tooltip: { trigger: 'axis' },
    grid: { left: 50, right: 20, top: 20, bottom: 36 },
    xAxis: { type: 'time' },
    yAxis: { type: 'value', min: domain.value.min, max: domain.value.max, scale: false },
    series: [
        {
            type: 'line',
            showSymbol: true,
            connectNulls: false,
            data: points.value.map((point) => [point.t, point.v]),
            markLine:
                thresholds.value.length === 0
                    ? undefined
                    : {
                        silent: true,
                        symbol: 'none',
                        data: thresholds.value.map((threshold) => ({
                            yAxis: threshold.value,
                            label: { formatter: threshold.label + ' ' + threshold.value }
                        }))
                    }
        }
    ]
}))

async function load() {
    const current = ++sequence
    if (String(until.value) !== route.query.historyTo) {
        await router.replace({
            query: { ...route.query, historyTo: String(until.value) },
            hash: route.hash
        })
        if (disposed || current !== sequence) return
    }
    loading.value = true
    error.value = ''
    try {
        const result = await runtimeService.history({
            assetId: props.assetId,
            from: until.value - hours.value * 3600000,
            to: until.value,
            pageNo: page.value,
            pageSize: 50
        })
        if (disposed || current !== sequence) return
        rows.value = result.list
        // `<ElPagination :total>` 只认 number（Element Plus 用 `typeof total !== 'number'` 判「没传」），
        // 而后端 `total` 是 Kotlin Long 序列化出来的字符串。本包不依赖 `@ui-kit/utils`，
        // 就地收敛：非法值退化成 0，而不是让 `NaN` 把分页条整块吃掉。
        total.value = Math.max(0, Math.trunc(Number(result.total ?? 0) || 0))
    } catch (cause) {
        if (!disposed && current === sequence) error.value = String((cause as Error).message ?? cause)
    } finally {
        if (current === sequence) loading.value = false
    }
}
async function change(hoursValue: number, pageValue = 1, to = until.value) {
    await router.push({
        query: {
            ...route.query,
            historyHours: String(hoursValue),
            historyPage: String(pageValue),
            historyTo: String(to)
        },
        hash: route.hash
    })
}
async function refresh() {
    await change(hours.value, 1, Date.now())
}
watch([() => props.assetId, hours, page, until], load, { immediate: true })
onBeforeUnmount(() => {
    disposed = true
    sequence++
})
</script>

<template>
    <section class="variable-history" :aria-label="t('scada.variableHistory')">
        <header>
            <h3>{{ t('scada.variableHistory') }}</h3>
            <ElSelect :model-value="hours" :aria-label="t('scada.historyRange')" @update:model-value="change($event)">
                <ElOption v-for="value in [1, 24, 168]" :key="value" :value="value"
                    :label="t('scada.historyHours' + value)" />
            </ElSelect>
            <ElButton :loading="loading" @click="refresh">{{ t('scada.refresh') }}</ElButton>
        </header>
        <p>{{ t('scada.historyPageHint') }}</p>
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <Echart v-if="numeric" :options="chart" height="220px" />
        <ElTable :data="rows" v-loading="loading" :empty-text="t('scada.noVariableHistory')" size="small">
            <ElTableColumn :label="t('scada.recordedAt')" min-width="165"><template #default="{ row }">{{
                new Date(row.recordedAt).toLocaleString()
                    }}</template></ElTableColumn>
            <ElTableColumn :label="t('scada.variableValue')" min-width="100"><template #default="{ row }">{{ row.value
                    ?? '—' }}</template></ElTableColumn>
            <ElTableColumn prop="quality" :label="t('scada.sampleQuality')" width="100" />
            <ElTableColumn prop="configurationRevision" :label="t('scada.assetRevision')" width="75" />
            <ElTableColumn prop="message" :label="t('scada.sampleMessage')" min-width="130" />
        </ElTable>
        <ElPagination :current-page="page" :page-size="50" :total="total" layout="total, prev, pager, next"
            @current-change="change(hours, $event)" />
    </section>
</template>

<style scoped>
.variable-history {
    border-top: 1px solid var(--el-border-color);
    margin-top: 24px;
    padding-top: 12px;
}

header {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

h3 {
    font-size: 14px;
    margin: 0 auto 0 0;
}

.el-select {
    width: 130px;
}

p {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.el-pagination {
    margin-top: 12px;
}
</style>
