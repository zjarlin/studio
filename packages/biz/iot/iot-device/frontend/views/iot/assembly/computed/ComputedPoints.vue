<!--
  计算点位配置页（设备装配工作台的一个页签）。

  页面只做三件事：看见有哪些计算点与它们的当前值、用已有测点拼一个公式、按当前值试算。
  「它产出之后怎么用」不在这一页：样本写进最新值/历史表，实时、历史、告警三条链路
  本来按 `identifier` 取值，所以配完就能在「实时数据」「采集历史」与告警规则里看到。
-->
<template>
    <div class="computed-panel">
        <div class="heading">
            <div>
                <h3>{{ t('iotAssembly.computed.title') }}</h3>
                <span class="muted">{{ t('iotAssembly.computed.hint') }}</span>
            </div>
            <div class="actions">
                <el-input v-model="keyword" :placeholder="t('iotAssembly.computed.search')" clearable size="default"
                    class="search" @keyup.enter="reload" @clear="reload" />
                <el-button :loading="loading" @click="reload">{{ t('iotAssembly.reloadPanel') }}</el-button>
                <el-button type="primary" :icon="Plus" :disabled="deviceId === ''" @click="openCreate">
                    {{ t('iotAssembly.computed.create') }}
                </el-button>
            </div>
        </div>

        <el-alert v-if="context.dirty.value" :title="t('iotAssembly.computed.saveAssemblyFirst')" type="warning"
            :closable="false" show-icon />
        <el-alert v-if="loadError" :title="t('iotAssembly.computed.loadFailed')" :description="loadError" type="error"
            :closable="false" show-icon />

        <el-table v-loading="loading" :data="rows" border :empty-text="t('iotAssembly.computed.empty')">
            <el-table-column prop="title" :label="t('iotAssembly.computed.name')" min-width="150"
                show-overflow-tooltip />
            <el-table-column prop="key" :label="t('iotAssembly.computed.key')" min-width="150"
                show-overflow-tooltip />
            <el-table-column :label="t('iotAssembly.computed.kind')" width="120">
                <template #default="{ row }">
                    <el-tag size="small" :type="kindType(row.kind)">{{ kindLabel(row.kind) }}</el-tag>
                </template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.computed.inputs')" min-width="180">
                <template #default="{ row }">
                    <span class="muted">{{ (row.inputs ?? []).join(' + ') || '—' }}</span>
                </template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.computed.unit')" width="90">
                <template #default="{ row }">{{ row.unit || '—' }}</template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.computed.lastValue')" min-width="130">
                <template #default="{ row }">
                    <span v-if="lastValue(row) === null" class="muted">—</span>
                    <span v-else>{{ lastValue(row) }}</span>
                </template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.computed.quality')" width="110">
                <template #default="{ row }">
                    <el-tag v-if="qualityOf(row)" size="small" :type="qualityOf(row) === 'OK' ? 'success' : 'warning'">
                        {{ qualityOf(row) }}
                    </el-tag>
                    <span v-else class="muted">—</span>
                </template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.computed.enabled')" width="90">
                <template #default="{ row }">
                    <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
                        {{ row.enabled ? t('iotAssembly.computed.on') : t('iotAssembly.computed.off') }}
                    </el-tag>
                </template>
            </el-table-column>
            <el-table-column :label="t('iotAssembly.operation')" width="150" fixed="right">
                <template #default="{ row }">
                    <el-button link type="primary" size="small" @click="openEdit(row)">
                        {{ t('iotAssembly.computed.edit') }}
                    </el-button>
                    <el-button link type="danger" size="small" @click="remove(row)">
                        {{ t('iotAssembly.computed.remove') }}
                    </el-button>
                </template>
            </el-table-column>
        </el-table>

        <el-dialog v-model="dialogVisible" :title="editing ? t('iotAssembly.computed.edit') : t('iotAssembly.computed.create')"
            width="820px" destroy-on-close append-to-body>
            <el-form label-width="110px" class="computed-form">
                <el-form-item :label="t('iotAssembly.computed.name')" required>
                    <el-input v-model="form.title" maxlength="60" show-word-limit />
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.key')" required>
                    <el-input v-model="form.key" :disabled="editing" maxlength="128"
                        :placeholder="t('iotAssembly.computed.keyPlaceholder')" />
                    <div class="muted form-tip">{{ t('iotAssembly.computed.keyTip') }}</div>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.kind')" required>
                    <el-radio-group v-model="form.kind">
                        <el-radio-button v-for="kind in KINDS" :key="kind" :value="kind">
                            {{ kindLabel(kind) }}
                        </el-radio-button>
                    </el-radio-group>
                    <div class="muted form-tip">{{ kindTip }}</div>
                </el-form-item>
                <el-form-item v-if="form.kind === 'WINDOW'" :label="t('iotAssembly.computed.windowSeconds')">
                    <el-input-number v-model="form.windowSeconds" :min="10" :max="2678400" :step="60"
                        :controls="false" />
                    <span class="muted form-tip-inline">{{ t('iotAssembly.computed.windowTip') }}</span>
                </el-form-item>
                <el-form-item v-if="form.kind === 'INTEGRAL'" :label="t('iotAssembly.computed.rateWindowSeconds')">
                    <el-input-number v-model="form.rateWindowSeconds" :min="1" :step="60" :controls="false" />
                    <span class="muted form-tip-inline">{{ t('iotAssembly.computed.rateTip') }}</span>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.expression')" required>
                    <div class="expression-box">
                        <ExpressionEditor v-model="form.expression" :keys="availableKeys" />
                    </div>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.references')">
                    <div class="references">
                        <el-tag v-for="key in referencedKeys" :key="key" size="small"
                            :type="availableKeySet.has(key) ? 'success' : 'danger'">{{ key }}</el-tag>
                        <span v-if="referencedKeys.length === 0" class="muted">
                            {{ t('iotAssembly.computed.noReference') }}
                        </span>
                    </div>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.unit')">
                    <el-input v-model="form.unit" class="short" maxlength="16"
                        :placeholder="t('iotAssembly.computed.unitPlaceholder')" />
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.precision')">
                    <el-input-number v-model="form.precision" :min="0" :max="6" :controls="false" />
                    <span class="muted form-tip-inline">{{ t('iotAssembly.computed.precisionTip') }}</span>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.staleMillis')">
                    <el-input-number v-model="form.staleMillis" :min="0" :step="1000" :controls="false" />
                    <span class="muted form-tip-inline">{{ t('iotAssembly.computed.staleTip') }}</span>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.historyPrecision')">
                    <el-input-number v-model="form.historyPrecision" :min="0" :max="100" :controls="false" />
                    <span class="muted form-tip-inline">{{ t('iotAssembly.computed.historyTip') }}</span>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.computed.enabled')">
                    <el-switch v-model="form.enabled" />
                </el-form-item>
            </el-form>

            <el-divider content-position="left">{{ t('iotAssembly.computed.testTitle') }}</el-divider>
            <div class="test-box">
                <div class="test-inputs">
                    <div v-for="key in referencedKeys" :key="key" class="test-input">
                        <span class="test-key">{{ key }}</span>
                        <el-input-number v-model="overrides[key]" :controls="false" size="small"
                            :placeholder="t('iotAssembly.computed.useCurrent')" />
                        <template v-if="form.kind === 'WINDOW'">
                            <span class="test-key">{{ t('iotAssembly.computed.testBaseline') }}</span>
                            <el-input-number v-model="baselineOverrides[key]" :controls="false" size="small"
                                :placeholder="t('iotAssembly.computed.testBaselinePlaceholder')" />
                        </template>
                    </div>
                    <div v-if="form.kind === 'INTEGRAL'" class="test-input">
                        <span class="test-key">{{ t('iotAssembly.computed.testDuration') }}</span>
                        <el-input-number v-model="durationSeconds" :min="1" :max="604800" :controls="false" size="small" />
                        <span class="muted">{{ t('iotAssembly.computed.testDurationTip') }}</span>
                    </div>
                    <span v-if="referencedKeys.length === 0" class="muted">
                        {{ t('iotAssembly.computed.noReference') }}
                    </span>
                </div>
                <div class="test-actions">
                    <el-button :loading="testing" :disabled="referencedKeys.length === 0" @click="runTest">
                        {{ t('iotAssembly.computed.test') }}
                    </el-button>
                    <span v-if="testResult" class="test-result">
                        <strong>{{ testText }}</strong>
                        <span v-if="testDetail" class="muted test-detail">{{ testDetail }}</span>
                        <span v-if="testResult.error" class="error-text">{{ testResult.error }}</span>
                    </span>
                </div>
            </div>

            <template #footer>
                <el-button @click="dialogVisible = false">{{ t('iotAssembly.computed.cancel') }}</el-button>
                <el-button type="primary" :loading="saving" @click="submit">
                    {{ t('iotAssembly.computed.save') }}
                </el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    COMPUTED_POINT_KINDS,
    collectExpressionKeys,
    type ComputedExpression,
    type ComputedPointKind,
    type ComputedPointRow,
    type ComputedPointTestResult,
} from '../../../../../shared/computed-point.ts'
import { IotComputedPointService, type ComputedPointDraft } from '../../../../../shared/computed-point-service.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ExpressionEditor from './ExpressionEditor.vue'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const service = useService(IotComputedPointService)
const KINDS = COMPUTED_POINT_KINDS

const deviceId = computed(() => String(props.context.target.id ?? ''))
const rows = ref<ComputedPointRow[]>([])
const loading = ref(false)
const loadError = ref('')
const keyword = ref('')
/** 最近值按点位键缓存：一次 `latest` 就能拿到整台设备（含计算点）的值。 */
const latest = ref<Record<string, number | null>>({})
const qualities = ref<Record<string, string>>({})

const dialogVisible = ref(false)
const editing = ref(false)
const saving = ref(false)
const testing = ref(false)
const testResult = ref<ComputedPointTestResult | null>(null)
/** 积分点试算的模拟时长（秒）：累计量是时间的函数，不给时长只能算出当前累计。 */
const durationSeconds = ref<number>(3600)
/** 窗口点试算的起点读数：按点位键填，留空就用真实状态（没有起点就不出数）。 */
const baselineOverrides = reactive<Record<string, number | null>>({})
const overrides = reactive<Record<string, number | null>>({})
const form = reactive<ComputedPointDraft>(blankDraft())

/** 可引用的键：本设备的测点（含组件带前缀的键）+ 其它计算点的键。 */
const availableKeys = computed(() => {
    const measurement = props.context.affordances.value
        .filter((item) => item.kind === 'PROPERTY')
        .map((item) => ({ key: item.key, title: item.title || item.key }))
    const computedPoints = rows.value
        .filter((row) => row.id !== form.id)
        .map((row) => ({ key: row.key, title: `${row.title}（计算点）` }))
    return [...measurement, ...computedPoints]
})
const availableKeySet = computed(() => new Set(availableKeys.value.map((item) => item.key)))
const referencedKeys = computed(() => collectExpressionKeys(form.expression))

const kindTip = computed(() => {
    switch (form.kind) {
        case 'INSTANT': return t('iotAssembly.computed.kindInstantTip')
        case 'INTEGRAL': return t('iotAssembly.computed.kindIntegralTip')
        default: return t('iotAssembly.computed.kindWindowTip')
    }
})

const testText = computed(() => {
    const result = testResult.value
    if (result === null) return ''
    if (result.value === null) return t('iotAssembly.computed.testNoValue')
    // 窗口点给了起点值：给的是「窗口到期时的值」，不是此刻的值。
    if (result.deltas !== null && result.deltas !== undefined) {
        return t('iotAssembly.computed.testWindowValue', { value: round(result.value) })
    }
    // 积分点带模拟时长时，给的是「按当前速率跑这么久之后」的预估累计，不是此刻的值。
    if ((result.simulatedSeconds ?? null) !== null && (result.simulatedSeconds ?? 0) > 0) {
        return t('iotAssembly.computed.testProjected', { value: round(result.value) })
    }
    return t('iotAssembly.computed.testValue', { value: round(result.value) })
})

/** 试算的第二行：积分点给速率与增量，窗口点给每个输入的增量，看清数是怎么来的。 */
const testDetail = computed(() => {
    const result = testResult.value
    if (result === null) return ''
    if (result.rate !== null && result.rate !== undefined && result.increment !== null && result.increment !== undefined) {
        return t('iotAssembly.computed.testIntegralDetail', {
            rate: round(result.rate),
            window: String(result.rateWindowSeconds ?? 0),
            seconds: String(result.simulatedSeconds ?? 0),
            increment: round(result.increment)
        })
    }
    if (result.deltas !== null && result.deltas !== undefined) {
        return Object.entries(result.deltas)
            .filter(([, value]) => value !== null)
            .map(([key, value]) => t('iotAssembly.computed.testWindowDelta', { key, value: round(value as number) }))
            .join('，')
    }
    return ''
})

function round(value: number): string {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
}

function blankDraft(): ComputedPointDraft {
    return {
        id: '', revision: '', key: '', title: '', kind: 'INSTANT',
        expression: { op: 'POINT', key: '' }, unit: '', precision: 2,
        windowSeconds: 3600, rateWindowSeconds: 3600, staleMillis: null,
        historyPrecision: null, enabled: true
    }
}

function kindLabel(kind: string): string {
    switch (kind) {
        case 'INSTANT': return t('iotAssembly.computed.kindInstant')
        case 'INTEGRAL': return t('iotAssembly.computed.kindIntegral')
        default: return t('iotAssembly.computed.kindWindow')
    }
}

function kindType(kind: string): 'primary' | 'success' | 'warning' {
    if (kind === 'INTEGRAL') return 'success'
    return kind === 'WINDOW' ? 'warning' : 'primary'
}

function lastValue(row: ComputedPointRow): number | null {
    const value = latest.value[row.key]
    return value === undefined ? null : value
}

function qualityOf(row: ComputedPointRow): string {
    return qualities.value[row.key] ?? ''
}

async function reload(): Promise<void> {
    if (deviceId.value === '') return
    loading.value = true
    loadError.value = ''
    try {
        // 最近值走**一条** `latest`（全设备，含计算点），不逐行取详情：
        // 一页 100 行就是 100/300 次请求，浏览器按域并发 6 条，翻页会明显卡。
        const [page, observations] = await Promise.all([
            service.page(deviceId.value, { keyword: keyword.value, pageSize: 100 }),
            props.context.latest().catch(() => []),
        ])
        rows.value = [...page.list]
        const values: Record<string, number | null> = {}
        const grades: Record<string, string> = {}
        for (const item of observations) {
            const raw = item.sample.value
            values[item.sample.key] = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
            grades[item.sample.key] = String(item.sample.quality ?? '')
        }
        latest.value = values
        qualities.value = grades
    } catch (cause) {
        loadError.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        loading.value = false
    }
}

function openCreate(): void {
    editing.value = false
    Object.assign(form, blankDraft())
    const first = availableKeys.value[0]
    if (first !== undefined) form.expression = { op: 'POINT', key: first.key }
    resetTest()
    dialogVisible.value = true
}

async function openEdit(row: ComputedPointRow): Promise<void> {
    editing.value = true
    resetTest()
    try {
        const detail = await service.detail(deviceId.value, row.id)
        Object.assign(form, {
            id: detail.point.id,
            revision: detail.point.revision,
            key: detail.point.key,
            title: detail.point.title,
            kind: detail.point.kind,
            expression: detail.expression,
            unit: detail.point.unit ?? '',
            precision: detail.point.precision,
            windowSeconds: detail.point.windowSeconds ?? 3600,
            rateWindowSeconds: detail.point.rateWindowSeconds ?? 3600,
            staleMillis: detail.point.staleMillis,
            historyPrecision: detail.point.historyPrecision,
            enabled: detail.point.enabled
        } satisfies ComputedPointDraft)
        dialogVisible.value = true
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

function resetTest(): void {
    testResult.value = null
    for (const key of Object.keys(overrides)) delete overrides[key]
    for (const key of Object.keys(baselineOverrides)) delete baselineOverrides[key]
}

async function runTest(): Promise<void> {
    if (deviceId.value === '') return
    testing.value = true
    try {
        const values: Record<string, number | null> = {}
        for (const [key, value] of Object.entries(overrides)) {
            if (typeof value === 'number' && Number.isFinite(value)) values[key] = value
        }
        const baseline: Record<string, number | null> = {}
        if (form.kind === 'WINDOW') {
            for (const [key, value] of Object.entries(baselineOverrides)) {
                if (typeof value === 'number' && Number.isFinite(value)) baseline[key] = value
            }
        }
        testResult.value = await service.test(deviceId.value, {
            pointId: form.id === '' ? null : form.id,
            kind: form.kind,
            expression: form.expression,
            values,
            baseline: Object.keys(baseline).length === 0 ? null : baseline,
            windowSeconds: form.kind === 'WINDOW' ? form.windowSeconds : null,
            rateWindowSeconds: form.kind === 'INTEGRAL' ? form.rateWindowSeconds : null,
            precision: form.precision,
            durationSeconds: form.kind === 'INTEGRAL' ? durationSeconds.value : null
        })
    } catch (cause) {
        testResult.value = {
            value: null,
            error: cause instanceof Error ? cause.message : String(cause),
            sources: [],
            state: null
        }
    } finally {
        testing.value = false
    }
}

async function submit(): Promise<void> {
    if (deviceId.value === '') return
    if (form.title.trim() === '' || form.key.trim() === '') {
        ElMessage.warning(t('iotAssembly.computed.titleAndKeyRequired'))
        return
    }
    saving.value = true
    try {
        await service.save({
            id: form.id === '' ? null : form.id,
            deviceId: deviceId.value,
            key: form.key.trim(),
            title: form.title.trim(),
            kind: form.kind,
            expression: form.expression,
            unit: form.unit.trim() === '' ? null : form.unit.trim(),
            precision: form.precision,
            windowSeconds: form.kind === 'WINDOW' ? form.windowSeconds : null,
            rateWindowSeconds: form.kind === 'INTEGRAL' ? form.rateWindowSeconds : null,
            staleMillis: form.staleMillis,
            historyPrecision: form.historyPrecision,
            enabled: form.enabled,
            expectedRevision: editing.value ? form.revision : null
        })
        ElMessage.success(t('iotAssembly.computed.saved'))
        dialogVisible.value = false
        await reload()
        // 实时/历史表按「点位键 → 名称、单位」渲染，改名后要立刻跟上，不必重进页面。
        await props.context.reloadComputedPoints()
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
        saving.value = false
    }
}

async function remove(row: ComputedPointRow): Promise<void> {
    try {
        await ElMessageBox.confirm(
            t('iotAssembly.computed.removeConfirm', { name: row.title }),
            t('iotAssembly.computed.remove'),
            { type: 'warning' }
        )
    } catch {
        return
    }
    try {
        await service.remove(deviceId.value, row.id)
        ElMessage.success(t('iotAssembly.computed.removed'))
        await reload()
        await props.context.reloadComputedPoints()
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

onMounted(reload)
defineExpose({ reload })
</script>

<style scoped>
.computed-panel {
    display: grid;
    gap: 12px;
}

.heading,
.actions,
.test-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.heading {
    justify-content: space-between;
}

.heading h3 {
    margin: 0 0 4px;
    font-size: 15px;
}

.muted {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.search {
    width: 220px;
}

.expression-box {
    width: 100%;
    padding: 10px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
}

.references {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}

.short {
    width: 160px;
}

.form-tip {
    margin-top: 2px;
}

.form-tip-inline {
    margin-left: 8px;
}

.test-box {
    display: grid;
    gap: 10px;
}

.test-inputs {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
}

.test-input {
    display: flex;
    align-items: center;
    gap: 6px;
}

.test-key {
    font-family: var(--el-font-family-mono, monospace);
    font-size: 12px;
}

.test-result {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
}

.error-text {
    color: var(--el-color-danger);
}
</style>
