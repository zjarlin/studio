<template>
    <div class="history-panel">
        <div class="history-heading">
            <div>
                <h3>{{ t('iotAssembly.history') }}</h3>
                <span>{{ t('iotAssembly.historyWindow') }}</span>
            </div>
            <div class="history-actions">
                <UiSelect v-model="propertyKey" clearable :aria-label="t('iotAssembly.historyProperty')"
                    :placeholder="t('iotAssembly.historyAllProperties')" class="property-select">
                    <UiOption v-for="key in propertyOptions" :key="key" :label="key" :value="key" />
                </UiSelect>
                <UiSelect v-model="preset" :aria-label="t('iotAssembly.historyRange')" class="range-select"
                    @change="onPresetChange">
                    <UiOption v-for="item in presetOptions" :key="item.value" :label="item.label"
                        :value="item.value" />
                    <UiOption :label="t('iotAssembly.historyCustomRange')" value="custom" />
                </UiSelect>
                <UiDatePicker v-if="preset === 'custom'" v-model="custom" type="datetimerange"
                    :start-placeholder="t('iotAssembly.historyRange')" :end-placeholder="t('iotAssembly.historyRange')"
                    value-format="x" class="range-picker" />
                <UiButton :loading="loading" @click="refresh">{{ t('iotAssembly.reload') }}</UiButton>
            </div>
        </div>
        <span v-if="preset === 'custom'" class="range-hint">{{ t('iotAssembly.historyCustomHint') }}</span>
        <UiAlert v-if="rangeError" :title="t('iotAssembly.historyRangeInvalid')" :description="rangeError"
            type="warning" :closable="false" show-icon />
        <UiAlert v-if="error" :title="t('iotAssembly.historyFailed')" :description="error" type="error"
            :closable="false" show-icon />
        <AssemblySamples v-loading="loading" :context="context" :rows="rows"
            :first-row="(page.pageNo - 1) * page.pageSize + 1" :empty-text="t('iotAssembly.historyEmpty')" />
        <Pagination :page="page.pageNo" :limit="page.pageSize" :total="total" @pagination="paginate" />
    </div>
</template>

<script setup lang="ts">
import { UiSelect, UiOption, UiDatePicker, UiButton, UiAlert } from '@zjarlin/ui-overlay'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AssemblySamples from '../observations/AssemblySamples.vue'
import type { AssemblyHistoryQuery, Observation } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import { DEFAULT_HISTORY_PAGE_SIZE, historyQuery } from './historyQuery.mjs'
import { HISTORY_PRESETS, resolveHistoryWindow } from './historyWindow.mjs'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const rows = ref<Observation[]>([])
const total = ref(0)
const page = ref({ pageNo: 1, pageSize: DEFAULT_HISTORY_PAGE_SIZE })
// 空值表示全部点位；只列当前装配已声明的属性，避免出现选不出数据的空筛选项。
const propertyKey = ref('')
const propertyOptions = computed(() =>
    props.context.affordances.value.filter((item) => item.kind === 'PROPERTY').map((item) => item.key)
)
const loading = ref(false)
const error = ref('')
const rangeError = ref('')
// 默认与后端一致：最近 24 小时。
const preset = ref('24h')
const custom = ref<[string | number, string | number] | undefined>()
const presetOptions = computed(() =>
    HISTORY_PRESETS.map((item) => ({ value: item.value, label: t(`iotAssembly.historyRange${item.value}`) }))
)
// 固定这一轮查询的时间上界，新增样本不会让翻页记录错位。
let period = { from: '', to: '' }
let requestId = 0

async function load(nextPage: typeof page.value, nextPeriod = period) {
    const currentRequest = ++requestId
    loading.value = true
    error.value = ''
    try {
        const data = await props.context.history(
            historyQuery(nextPage, nextPeriod, propertyKey.value) as AssemblyHistoryQuery
        )
        if (currentRequest !== requestId) {
            return
        }
        rows.value = data.list
        total.value = Number(data.total)
        page.value = nextPage
        period = nextPeriod
    } catch (failure) {
        if (currentRequest === requestId) {
            error.value = failure instanceof Error ? failure.message : String(failure)
        }
    } finally {
        if (currentRequest === requestId) {
            loading.value = false
        }
    }
}

function currentWindow() {
    return resolveHistoryWindow(preset.value, Date.now(), {
        start: custom.value?.[0],
        end: custom.value?.[1]
    })
}

function refresh() {
    const window = currentWindow()
    if (window.error) {
        // 不合法就只提示，保留上次成功的数据与时间窗口。
        rangeError.value = window.error
        return
    }
    rangeError.value = ''
    return load({ pageNo: 1, pageSize: page.value.pageSize }, { from: window.from!, to: window.to! })
}

function onPresetChange() {
    // 切到自定义时先让用户选时间，不立刻用空区间查询。
    if (preset.value === 'custom' && !custom.value) {
        return
    }
    return refresh()
}

function paginate(value: { page: number; limit: number }) {
    const pageNo = value.limit === page.value.pageSize ? value.page : 1
    return load({ pageNo, pageSize: value.limit })
}
onMounted(refresh)
// 切换点位筛选后回到第一页，避免停留在上一筛选的空页上。
watch(propertyKey, () => {
    refresh()
})
onBeforeUnmount(() => {
    requestId += 1
})
</script>

<style scoped>
.history-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.history-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.history-heading h3 {
    margin: 0 0 4px;
}

.history-heading span,
.range-hint {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.history-heading .property-select {
    width: 160px;
}

.history-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.range-select {
    width: 160px;
}

.range-picker {
    width: 380px;
}

@media (max-width: 700px) {

    .range-select,
    .range-picker {
        width: 100%;
    }
}
</style>
