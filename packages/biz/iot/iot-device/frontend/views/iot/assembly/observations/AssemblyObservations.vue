<template>
    <div class="observations-panel">
        <div class="heading">
            <div>
                <h3>{{ t('iotAssembly.liveData') }}</h3><span class="muted">{{
                    refreshedAt
                        ? t('iotAssembly.updatedAt', { time: time(refreshedAt) })
                        : t('iotAssembly.waitingForData')
                    }}</span>
            </div>
            <div class="refresh-actions">
                <UiSwitch v-model="autoRefresh" :active-text="autoRefresh && countdown
                        ? t('iotAssembly.autoRefreshIn', { seconds: countdown })
                        : t('iotAssembly.autoRefresh')
                    " />
                <UiButton :loading="refreshing" :disabled="reading" @click="refresh">{{
                    t('iotAssembly.reload')
                    }}</UiButton>
                <UiButton type="primary" plain :disabled="context.dirty.value || refreshing || !connections.length"
                    :loading="reading" @click="readOnce">{{ t('iotAssembly.readOnce') }}</UiButton>
            </div>
        </div>
        <UiAlert v-if="refreshError" :title="t('iotAssembly.refreshFailed')" :description="refreshError" type="error"
            :closable="false" show-icon />
        <UiAlert v-if="context.dirty.value" :title="t('iotAssembly.saveFirst')" type="warning" :closable="false" />
        <UiAlert v-else-if="!context.configuration.value?.enabled" :title="t('iotAssembly.collectionStopped')"
            type="info" :closable="false" show-icon />
        <div class="observation-summary" aria-live="polite">
            <span>{{
                t('iotAssembly.connectionCount', { running: runningCount, total: connections.length })
                }}</span>
            <span>{{
                t('iotAssembly.pointCount', { received: latest.length, total: readablePointCount })
                }}</span>
            <UiTag :type="badCount ? 'warning' : 'info'" size="small">{{
                t('iotAssembly.badCount', { count: badCount })
                }}</UiTag>
        </div>
        <UiTable :data="connections" border :empty-text="t('iotAssembly.noConnections')">
            <UiTableColumn prop="name" :label="t('iotAssembly.connection')" min-width="170" />
            <UiTableColumn prop="protocolCode" :label="t('iotAssembly.protocol')" width="135" />
            <UiTableColumn :label="t('common.status')" min-width="260"><template #default="{ row }"><UiTag
                        :type="stateType(row.state)">{{ stateLabel(row.state) }}</UiTag></template></UiTableColumn>
            <UiTableColumn :label="t('iotAssembly.lastAttempt')" min-width="190"><template #default="{ row }">{{ time(row.lastAttemptAt) }}</template></UiTableColumn>
            <UiTableColumn :label="t('iotAssembly.lastSuccess')" min-width="190"><template #default="{ row }">{{
                time(row.lastSuccessAt) }}</template></UiTableColumn>
            <UiTableColumn prop="error" :label="t('iotAssembly.error')" min-width="230"
                show-overflow-tooltip><template #default="{ row }"><span :class="{ 'error-text': row.error }">{{
                        row.error || '—' }}</span></template></UiTableColumn>
        </UiTable>
        <AssemblySamples :context="context" :rows="latest" />
        <UiCollapse>
            <UiCollapseItem v-if="writable.length || actions.length" :title="t('iotAssembly.writableAndActions')"
                name="control">
                <UiTable :data="writable" border><UiTableColumn prop="key"
                        :label="t('iotAssembly.writableProperties')" min-width="210" /><UiTableColumn
                        :label="t('iotAssembly.writeValue')"><template #default="{ row }">
                            <ValueEditor v-model="writeValues[row.key]" :schema="row.schema" />
                        </template></UiTableColumn><UiTableColumn :label="t('iotAssembly.operation')"
                        width="125"><template #default="{ row }"><UiButton type="warning" :disabled="!canOperate"
                                :loading="operating === row.key"
                                @click="execute('write', row.key, writeValues[row.key])">{{ t('iotAssembly.writeButton')
                                }}</UiButton></template></UiTableColumn></UiTable>
                <UiTable :data="actions" border class="spaced"><UiTableColumn prop="key"
                        :label="t('iotAssembly.actionLabel')" min-width="210" /><UiTableColumn
                        :label="t('iotAssembly.actionArguments')"><template #default="{ row }">
                            <ValueEditor v-if="row.schema.input" v-model="actionValues[row.key]"
                                :schema="row.schema.input" /><span v-else>{{ t('iotAssembly.noArguments') }}</span>
                        </template></UiTableColumn><UiTableColumn :label="t('iotAssembly.operation')"
                        width="125"><template #default="{ row }"><UiButton type="warning" :disabled="!canOperate"
                                :loading="operating === row.key"
                                @click="execute('invoke', row.key, actionValues[row.key])">{{
                                    t('iotAssembly.executeButton') }}</UiButton></template></UiTableColumn></UiTable>
            </UiCollapseItem>
            <UiCollapseItem :title="t('iotAssembly.eventsTitle')" name="events"><UiTable :data="events"
                    max-height="400"><UiTableColumn prop="key" :label="t('iotAssembly.eventLabel')" /><UiTableColumn
                        prop="source" :label="t('iotAssembly.eventSource')" /><UiTableColumn
                        :label="t('iotAssembly.eventData')"><template #default="{ row }">{{ format(row.data)
                            }}</template></UiTableColumn><UiTableColumn :label="t('iotAssembly.receivedAt')"
                        min-width="220"><template #default="{ row }">{{ time(row.receivedAt)
                            }}</template></UiTableColumn></UiTable></UiCollapseItem>
            <UiCollapseItem :title="t('iotAssembly.operationsTitle')" name="operations"><UiTable :data="records"
                    max-height="400"><UiTableColumn prop="key"
                        :label="t('iotAssembly.propertyOrAction')" /><UiTableColumn
                        :label="t('iotAssembly.executionState')"><template #default="{ row }">{{
                            operationState(row.state) }}</template></UiTableColumn><UiTableColumn
                        :label="t('iotAssembly.executionResult')" min-width="350"><template #default="{ row }">{{
                            format(row.result) }}</template></UiTableColumn><UiTableColumn
                        :label="t('iotAssembly.time')" min-width="220"><template #default="{ row }">{{
                            time(row.createdAt) }}</template></UiTableColumn></UiTable></UiCollapseItem>
        </UiCollapse>
    </div>
</template>
<script setup lang="ts">
import { UiSwitch, UiButton, UiAlert, UiTag, UiTable, UiTableColumn, UiCollapse, UiCollapseItem } from '@zjarlin/ui-overlay'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AssemblyOperationKind, Observation, OperationRecord } from '../shared/types.ts'
import type { ConnectionStatusView } from '../../../../../shared/assembly.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import AssemblySamples from './AssemblySamples.vue'
import { AUTO_REFRESH_INTERVAL_MS, remainingSeconds } from './refreshCountdown.mjs'
import { formatSampleValue as format, formatSampleTime } from './samplePresentation.ts'
import ValueEditor from './ValueEditor.vue'
const props = defineProps<{ context: AssemblyContext }>()
const { t, te, locale } = useI18n()
const autoRefresh = ref(true),
    refreshing = ref(false),
    refreshError = ref(''),
    refreshedAt = ref('')
const latest = ref<Observation[]>([]),
    records = ref<OperationRecord[]>([])
// 用后端契约 `ConnectionStatusView` 而不是手写近似形状：那边的可空位是「恒出键、
// 无值时为 null」，写 `?: string` 会在 `context.status()` 返回处直接类型不符，
// 而且会让模板把 null 当成 undefined 用（`formatSampleTime(null)` 与不传是两回事）。
const status = ref<ConnectionStatusView[]>([])
const events = ref<
    { id: string; key: string; source: string; data: unknown; receivedAt: string }[]
>([])
const reading = ref(false),
    operating = ref('')
const writeValues = reactive<Record<string, unknown>>({}),
    actionValues = reactive<Record<string, unknown>>({})
const writable = computed(() =>
    props.context.affordances.value.filter(
        (p) =>
            p.kind === 'PROPERTY' &&
            !p.schema.readOnly &&
            props.context.configuration.value?.properties.some((b) => b.key === p.key && b.writeAddress)
    )
)
const actions = computed(() =>
    props.context.affordances.value.filter(
        (a) =>
            a.kind === 'ACTION' && props.context.configuration.value?.actions.some((b) => b.key === a.key)
    )
)
const canOperate = computed(
    () => !props.context.dirty.value && props.context.configuration.value?.enabled && !operating.value
)
/**
 * 按 DataSchema 生成控件初值。编辑器显示默认值（开关 false、数字 0、对象骨架）却不同步父状态时，
 * 点执行会发出 value: null，后端 inputSchema 校验随即抛 IllegalArgumentException。
 */
function defaultFor(schema?: Record<string, any>): unknown {
    if (!schema) return null
    if (schema.default !== undefined) return schema.default
    if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0]
    switch (schema.type) {
        case 'boolean':
            return false
        case 'number':
        case 'integer':
            return schema.minimum ?? 0
        case 'string':
            return ''
        case 'array':
            return []
        case 'object':
            return Object.fromEntries(
                Object.entries(schema.properties ?? {}).map(([key, child]) => [
                    key,
                    defaultFor(child as Record<string, any>)
                ])
            )
        default:
            return null
    }
}
// affordances 异步加载，就绪后补齐初值；只补未赋值的键，不覆盖用户已输入的内容。
watch(
    [writable, actions],
    ([writableRows, actionRows]) => {
        writableRows.forEach((p) => {
            if (writeValues[p.key] === undefined) writeValues[p.key] = defaultFor(p.schema)
        })
        actionRows.forEach((a) => {
            if (a.schema?.input && actionValues[a.key] === undefined) {
                actionValues[a.key] = defaultFor(a.schema.input)
            }
        })
    },
    { immediate: true }
)
const connections = computed(() =>
    (props.context.configuration.value?.connections ?? []).map((connection) => ({
        ...connection,
        ...status.value.find((row) => row.connectionId === connection.id),
        state:
            props.context.configuration.value?.enabled && connection.enabled
                ? (status.value.find((row) => row.connectionId === connection.id)?.state ?? 'WAITING')
                : 'DISABLED'
    }))
)
const runningCount = computed(
    () =>
        connections.value.filter((row) => row.state === 'RUNNING' || row.state === 'DEGRADED').length
)
const badCount = computed(() => latest.value.filter((row) => row.sample.quality !== 'OK').length)
/**
 * 点位总数的分母只能是**可读点**，不能是物模型属性总数。
 *
 * 只写点（心跳、绿灯、限速这类 `writeOnly` 属性）没有读取地址，永远收不到样本；
 * 拿 `properties.length` 当分母，会稳定显示「49 / 52」，看上去像丢了三个点，
 * 而实际是这三个点本来就不该出现在「已收到」这一栏里。判据用绑定上有没有
 * `readAddress`（只写点没有），不再看物模型 schema —— 页面上渲染的是绑定事实。
 */
const readablePointCount = computed(
    () => (props.context.configuration.value?.properties ?? []).filter((b) => b.readAddress?.trim()).length
)
const stateLabel = (state: string) =>
    te(`iotAssembly.states.${state}`) ? t(`iotAssembly.states.${state}`) : state
const operationState = (state: string) =>
    te(`iotAssembly.operationStates.${state}`) ? t(`iotAssembly.operationStates.${state}`) : state
const stateTypes: Record<string, 'success' | 'info' | 'warning'> = {
    RUNNING: 'success',
    // 部分点位坏、其余仍在刷新：这是降级不是断线，用 warning 与真正离线的 danger 区分开。
    DEGRADED: 'warning',
    DISABLED: 'info',
    WAITING: 'warning',
    STALE: 'warning'
}
const stateType = (state: string) => stateTypes[state] ?? 'danger'
const time = (value?: string) => formatSampleTime(value, locale.value)
const pending = new Map<string, { body: string; requestKey: string }>()
let stopped = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    after = '0'
function clearTimer() {
    if (timer) {
        clearTimeout(timer)
    }
    timer = undefined
}
// 自动刷新的到期时间与倒计时共用同一个时钟，界面显示的就是真实的等待时间。
const nextRefreshAt = ref(0)
const nowTick = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
const countdown = computed(() =>
    autoRefresh.value ? remainingSeconds(nextRefreshAt.value, nowTick.value) : 0
)
function startTicker() {
    if (ticker) return
    ticker = setInterval(() => {
        nowTick.value = Date.now()
    }, 500)
}
function stopTicker() {
    if (ticker) clearInterval(ticker)
    ticker = undefined
}
function scheduleRefresh() {
    clearTimer()
    if (!stopped && autoRefresh.value) {
        nextRefreshAt.value = Date.now() + AUTO_REFRESH_INTERVAL_MS
        nowTick.value = Date.now()
        startTicker()
        timer = setTimeout(refresh, AUTO_REFRESH_INTERVAL_MS)
    } else {
        nextRefreshAt.value = 0
        stopTicker()
    }
}
async function refresh() {
    if (stopped || refreshing.value || reading.value) {
        return
    }
    clearTimer()
    refreshing.value = true
    try {
        const result = await Promise.all([
            props.context.latest(),
            props.context.status(),
            props.context.operations(),
            props.context.events(after)
        ])
        if (stopped) return
        latest.value = result[0]
        status.value = result[1]
        records.value = result[2]
        if (result[3].length) {
            after = result[3][result[3].length - 1].id
            events.value = [...result[3].reverse(), ...events.value].slice(0, 500)
        }
        refreshedAt.value = new Date().toISOString()
        refreshError.value = ''
    } catch (error) {
        if (stopped) {
            return
        }
        // 保留最后一次成功数据，并暂停刷新，避免把旧值伪装成最新值。
        refreshError.value = error instanceof Error ? error.message : String(error)
        autoRefresh.value = false
    } finally {
        refreshing.value = false
        scheduleRefresh()
    }
}
async function readOnce() {
    clearTimer()
    reading.value = true
    try {
        const values = await props.context.readPoints()
        if (stopped) {
            return
        }
        const sampledAt = new Date().toISOString()
        latest.value = values.map((sample) => ({ id: sample.propertyId, sampledAt, sample }))
        refreshedAt.value = sampledAt
    } finally {
        reading.value = false
        scheduleRefresh()
    }
}
async function execute(kind: string, key: string, value: unknown) {
    await useMessageBox().confirm(
        t(kind === 'write' ? 'iotAssembly.controlConfirmWrite' : 'iotAssembly.controlConfirmInvoke', { key }),
        t('iotAssembly.controlConfirmTitle')
    )
    const body = JSON.stringify({
        expectedRevision: props.context.view.value?.revision,
        key,
        value: value ?? null
    })
    const previous = pending.get(`${kind}:${key}`)
    const requestKey = previous?.body === body ? previous.requestKey : crypto.randomUUID()
    pending.set(`${kind}:${key}`, { body, requestKey })
    operating.value = key
    try {
        const result = await props.context.operate(kind as AssemblyOperationKind, {
            ...JSON.parse(body),
            requestKey
        })
        records.value = [result, ...records.value.filter((r) => r.id !== result.id)]
        if (result.state === 'PUBLISHED') {
            pending.delete(`${kind}:${key}`)
            useMessage().info(t('iotAssembly.commandPublished'))
        } else if (result.state === 'SUCCEEDED') {
            pending.delete(`${kind}:${key}`)
            useMessage().success(t('iotAssembly.executeSucceeded'))
        } else useMessage().warning(t('iotAssembly.executeUnconfirmed', { state: operationState(result.state) }))
    } finally {
        operating.value = ''
    }
}
watch(autoRefresh, (enabled) => {
    if (enabled) {
        void refresh()
    } else {
        // 关掉自动刷新要同时停掉倒计时，否则开关旁边会留一个不动的秒数。
        clearTimer()
        stopTicker()
        nextRefreshAt.value = 0
    }
})
onMounted(() => {
    void refresh()
})
onBeforeUnmount(() => {
    stopped = true
    clearTimer()
    stopTicker()
})
</script>
<style scoped>
.observations-panel {
    display: grid;
    gap: 18px;
}
.heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
}
.spaced {
    margin-top: 16px;
}
.heading,
.refresh-actions,
.observation-summary {
    flex-wrap: wrap;
}
.heading h3 {
    margin: 0 0 4px;
    font-size: 16px;
}
.refresh-actions,
.observation-summary {
    display: flex;
    align-items: center;
    gap: 16px;
}
.observation-summary {
    padding: 12px 16px;
    background: var(--el-fill-color-light);
    border-radius: 6px;
}
.muted {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}
.error-text {
    color: var(--el-color-danger);
}
</style>
