<script setup lang="ts">
import { MagicStick, Refresh } from '@element-plus/icons-vue'
import { useI18n } from '@scada-host/host/i18n.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'
import { ScadaWorkshopService } from '../../../shared/index.ts'
import { CELL_FORMATS, formatCell, REPORT_FUNCTIONS } from '../report-table/report-table.mjs'
import {
    buildQueryRequest,
    buildQuerySql,
    QUERY_CATEGORIES,
    validateRange
} from './query-guide.mjs'

const props = defineProps<{ deviceId: string }>()
const { t } = useI18n()
// 查询向导把「类别 → 端点」的映射留在纯函数里，真正发请求的是注入的服务。
const workshopService = useService(ScadaWorkshopService)

const LEVELS = [
    { value: 'NORMAL', label: '一般' },
    { value: 'SERIOUS', label: '严重' }
]

const category = ref('alarms')
const level = ref('')
const metric = ref('')
const propertyId = ref('')
const range = ref<[Date, Date] | null>([new Date(Date.now() - 3600_000), new Date()])
const bucketSeconds = ref(60)
const limit = ref(200)
const after = ref('')

const loading = ref(false)
const error = ref('')
const rows = ref<Record<string, unknown>[]>([])
// 报表能力（白皮书 §5.7.1 表格）：列格式规范与合计函数。
const columnFormats = ref<Record<string, string>>({})
const summaryFunction = ref('SUM')

const rangeError = computed(() =>
    validateRange(range.value?.[0]?.toISOString() ?? '', range.value?.[1]?.toISOString() ?? '')
)

// 向导的两个产物：可执行请求（主）与等价 SQL 预览。
const options = computed(() => ({
    category: category.value,
    deviceId: props.deviceId,
    propertyId: propertyId.value,
    level: level.value,
    metric: metric.value,
    from: range.value?.[0]?.toISOString() ?? '',
    to: range.value?.[1]?.toISOString() ?? '',
    bucketSeconds: bucketSeconds.value,
    limit: limit.value,
    after: after.value
}))
const previewSql = computed(() => buildQuerySql(options.value))
const requestPreview = computed(() => buildQueryRequest(options.value))
// 模板不直接引用全局构造器，这里先拼好请求预览。
const requestPreviewText = computed(() => {
    const { method, path, query } = requestPreview.value
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
        if (value) params.set(key, String(value))
    }
    return `${method} ${path}?${params.toString()}`
})

async function run() {
    if (rangeError.value) {
        error.value = rangeError.value
        return
    }
    loading.value = true
    error.value = ''
    try {
        const result = await workshopService.query(requestPreview.value)
        rows.value = normalize(result)
    } catch (failure) {
        error.value = failure instanceof Error ? failure.message : String(failure)
        rows.value = []
    } finally {
        loading.value = false
    }
}

// 结果可能是数组，或 {list,total} 分页结构。
function normalize(result: unknown): Record<string, unknown>[] {
    if (Array.isArray(result)) return result as Record<string, unknown>[]
    const list = (result as { list?: unknown })?.list
    return Array.isArray(list) ? (list as Record<string, unknown>[]) : []
}

const columns = computed(() => {
    const first = rows.value[0]
    return first ? Object.keys(first).slice(0, 8) : []
})

// 列显示文本：应用该列的格式规范。
function displayCell(key: string, value: unknown) {
    const text = formatCell(value, columnFormats.value[key] ?? 'auto')
    return text === '' ? '—' : text
}

// 数值列：整列都可解析为数值时才参与合计。
const numericColumns = computed(() =>
    columns.value.filter(
        (key) =>
            rows.value.length > 0 &&
            rows.value.every(
                (row) => row[key] === null || row[key] === undefined || Number.isFinite(Number(row[key]))
            )
    )
)

const summaryRow = computed(() => {
    const fn = REPORT_FUNCTIONS[summaryFunction.value]
    if (!fn) return [] as string[]
    return columns.value.map((key) => {
        if (!numericColumns.value.includes(key)) return ''
        const values = rows.value.map((row) => Number(row[key])).filter((n) => Number.isFinite(n))
        const result = fn(values)
        return result === null || result === undefined
            ? ''
            : formatCell(result, columnFormats.value[key] ?? 'auto')
    })
})

function setColumnFormat(key: string, format: string) {
    columnFormats.value = { ...columnFormats.value, [key]: format }
}

function copySql() {
    navigator.clipboard?.writeText(previewSql.value)
    ElMessage.success(t('scada.querySqlCopied'))
}
</script>

<template>
    <div class="query-guide">
        <div class="guide-form">
            <ElForm label-position="top" class="guide-fields">
                <ElFormItem :label="t('scada.queryCategory')">
                    <ElSelect v-model="category" size="small">
                        <ElOption v-for="item in QUERY_CATEGORIES" :key="item.value" :label="item.label"
                            :value="item.value" />
                    </ElSelect>
                </ElFormItem>
                <ElFormItem v-if="category === 'buckets'" :label="t('scada.queryProperty')">
                    <ElInput v-model="propertyId" size="small" placeholder="propertyId" />
                </ElFormItem>
                <ElFormItem v-if="category === 'alarms'" :label="t('scada.alarmLevel')">
                    <ElSelect v-model="level" size="small" clearable>
                        <ElOption v-for="item in LEVELS" :key="item.value" :label="item.label" :value="item.value" />
                    </ElSelect>
                </ElFormItem>
                <ElFormItem v-if="category === 'alarms'" :label="t('scada.queryMetric')">
                    <ElInput v-model="metric" size="small" :placeholder="t('scada.queryMetricPlaceholder')" />
                </ElFormItem>
                <ElFormItem :label="t('scada.queryRange')" :error="rangeError ?? ''">
                    <ElDatePicker v-model="range" type="datetimerange" size="small" start-placeholder="开始"
                        end-placeholder="结束" />
                </ElFormItem>
                <ElFormItem v-if="category === 'events'" :label="t('scada.queryAfter')">
                    <ElInput v-model="after" size="small" placeholder="eventId" />
                </ElFormItem>
                <ElFormItem v-if="category === 'buckets'" :label="t('scada.queryBucketSeconds')">
                    <ElInputNumber v-model="bucketSeconds" size="small" :min="1" :max="86400" />
                </ElFormItem>
                <ElFormItem :label="t('scada.queryLimit')">
                    <ElInputNumber v-model="limit" size="small" :min="1" :max="1000" />
                </ElFormItem>
            </ElForm>
            <div class="guide-actions">
                <ElButton type="primary" :icon="MagicStick" :loading="loading" @click="run">
                    {{ t('scada.queryGenerate') }}
                </ElButton>
                <ElButton text @click="run">{{ t('scada.refresh') }}</ElButton>
            </div>
        </div>

        <div class="guide-preview">
            <div class="preview-head">
                <strong>{{ t('scada.querySql') }}</strong>
                <ElButton link type="primary" :icon="Refresh" @click="copySql">
                    {{ t('scada.querySqlCopy') }}
                </ElButton>
            </div>
            <pre class="sql-block mono">{{ previewSql }}</pre>
            <div class="preview-head">
                <strong>{{ t('scada.queryRequest') }}</strong>
            </div>
            <pre class="sql-block mono">{{ requestPreviewText }}</pre>
        </div>

        <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

        <div v-if="rows.length" class="report-toolbar">
            <span class="report-label">{{ t('scada.reportSummary') }}</span>
            <ElSelect v-model="summaryFunction" size="small" class="report-fn">
                <ElOption v-for="name in ['SUM', 'AVG', 'MAX', 'MIN', 'COUNT']" :key="name" :label="name"
                    :value="name" />
            </ElSelect>
            <span class="report-hint">{{ t('scada.reportFormatHint') }}</span>
        </div>

        <ElTable v-if="rows.length" v-loading="loading" :data="rows" class="guide-result" size="small">
            <ElTableColumn v-for="key in columns" :key="key" :label="key" :prop="key" min-width="140"
                show-overflow-tooltip>
                <template #header>
                    <div class="report-header">
                        <span>{{ key }}</span>
                        <ElSelect :model-value="columnFormats[key] ?? 'auto'" size="small" class="report-format"
                            @update:model-value="(v: string) => setColumnFormat(key, v)">
                            <ElOption v-for="fmt in CELL_FORMATS" :key="fmt.value" :label="fmt.label"
                                :value="fmt.value" />
                        </ElSelect>
                    </div>
                </template>
                <template #default="{ row }">{{ displayCell(key, row[key]) }}</template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.reportSummary')" min-width="140">
                <template #default="{ $index }">
                    <span v-if="$index === 0" class="report-summary mono">{{ summaryRow.join(' | ') }}</span>
                    <span v-else />
                </template>
            </ElTableColumn>
        </ElTable>
        <ElEmpty v-else :description="t('scada.queryEmpty')" :image-size="90" />
    </div>
</template>

<style scoped>
.query-guide {
    display: grid;
    gap: 10px;
}

.guide-form,
.guide-preview {
    display: grid;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 4px;
    background: var(--el-fill-color-extra-light);
}

.guide-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0 12px;
}

.guide-actions {
    display: flex;
    gap: 8px;
}

.preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.sql-block {
    max-height: 180px;
    overflow: auto;
    margin: 0;
    padding: 8px 10px;
    border-radius: 4px;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-all;
}

.mono {
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}

.report-toolbar,
.report-header {
    display: flex;
    align-items: center;
    gap: 6px;
}

.report-toolbar {
    padding: 6px 0;
}

.report-label,
.report-hint {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.report-fn {
    width: 96px;
}

.report-format {
    width: 92px;
}

.report-header {
    justify-content: space-between;
}

.report-summary {
    color: var(--el-color-primary);
    font-size: 12px;
}

.guide-result {
    width: 100%;
}
</style>
