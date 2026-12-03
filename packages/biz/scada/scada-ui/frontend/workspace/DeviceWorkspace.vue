<script setup lang="ts">
import {
    Loading,
    MoreFilled,
    Plus,
    Refresh,
    Search,
    Setting,
    VideoPause
} from '@element-plus/icons-vue'
import { useI18n } from '@scada-host/host/i18n.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { useVisibilityPolling } from '@zjarlin/ui-kit/composables/use-visibility-polling'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
    ScadaDeviceWorkspaceService,
    type AssemblyOperationView,
    type AssemblyView,
    type DeviceAssetView,
    type DeviceObservationView,
    type DeviceSampleView
} from '../../shared/index.ts'
import QueryGuidePanel from '../capabilities/query-guide/QueryGuidePanel.vue'
import { modelKeyOfDocument } from './model-key.mjs'
import type { CollectionState } from './types.ts'

const { t } = useI18n()
// 设备装配与观测全部经注入的服务：端点归 backend，页面只负责渲染与交互。
const deviceService = useService(ScadaDeviceWorkspaceService)
const props = defineProps<{
    initialDeviceId?: string
    initialTab?: string
}>()
const emit = defineEmits<{
    context: [context: { deviceId: string; tab: string; replace?: boolean }]
}>()
const tabs = ['live', 'history', 'query', 'operations']

const devices = ref<DeviceAssetView[]>([])
const selected = ref(props.initialDeviceId ?? '')

const total = ref(0)
const page = ref(1)
const deviceKeyword = ref('')
const assembly = ref<AssemblyView>()
const latest = ref<DeviceObservationView[]>([])
const history = ref<DeviceObservationView[]>([])
const operations = ref<AssemblyOperationView[]>([])
const historyTotal = ref(0)
const historyPage = ref(1)
const busy = ref(false)
const devicesLoading = ref(false)
const error = ref('')
const tab = ref(tabs.includes(props.initialTab ?? '') ? props.initialTab! : 'live')
const configVisible = ref(false)
const configText = ref('')
const modelVisible = ref(false)
const modelText = ref(
    JSON.stringify(
        {
            '@context': 'https://www.w3.org/2022/wot/td/v1.1',
            '@type': 'tm:ThingModel',
            title: '',
            properties: {}
        },
        null,
        2
    )
)

/**
 * 模型标识由文档标题派生，对话框里只读展示。
 *
 * 服务端 `publishModel()` 只采信库里已存在的键，新模型一律按标题重新派生，
 * 所以这里**必须**与服务端同一个函数算出来 —— 否则用户看到一个值、库里存另一个。
 */
const modelKey = computed(() => modelKeyOfDocument(modelText.value))

const selectedName = computed(
    () =>
        devices.value.find((item) => String(item.id) === selected.value)?.name ||
        (selected.value ? '#' + selected.value : '')
)
const configuredPointCount = computed(() => {
    const points = assembly.value?.configuration.properties
    return Array.isArray(points) ? points.length : 0
})
const healthyPointCount = computed(
    () => latest.value.filter((item) => qualityLevel(item.sample.quality) === 'good').length
)
const abnormalPointCount = computed(
    () => latest.value.filter((item) => qualityLevel(item.sample.quality) !== 'good').length
)
const lastSample = computed(() => {
    if (!latest.value.length) return undefined
    return [...latest.value].sort(
        (left, right) => new Date(right.sampledAt).getTime() - new Date(left.sampledAt).getTime()
    )[0]
})
const collectionState = computed<CollectionState>(() => {
    if (!selected.value) return { label: t('scada.unselected'), tone: 'neutral' }
    if (!assembly.value) return { label: t('scada.loading'), tone: 'pending' }
    if (!assembly.value.configuration.enabled) {
        return { label: t('scada.stopped'), tone: 'stopped' }
    }
    if (!latest.value.length) return { label: t('scada.waitingData'), tone: 'pending' }
    return { label: t('scada.running'), tone: 'running' }
})
const qualitySummary = computed(() => {
    if (!assembly.value) return t('scada.unselected')
    if (!latest.value.length) return t('scada.noPoints')
    if (!abnormalPointCount.value) return t('scada.qualityNormal')
    return `${abnormalPointCount.value} ${t('scada.qualityAbnormal')}`
})

function qualityLevel(quality: unknown): 'good' | 'bad' | 'unknown' {
    const value = String(quality ?? '').toLowerCase()
    if (['good', 'ok', 'normal'].includes(value)) return 'good'
    if (['bad', 'error', 'failed', 'invalid'].some((token) => value.includes(token))) return 'bad'
    return 'unknown'
}

function qualityLabel(quality: unknown) {
    const level = qualityLevel(quality)
    if (level === 'good') return t('scada.qualityNormal')
    if (level === 'bad') return t('scada.qualityBad')
    return quality ? String(quality) : t('scada.qualityUnknown')
}

function display(value: unknown) {
    if (value === null || value === undefined) return '—'
    if (typeof value === 'string') return value
    return JSON.stringify(value)
}

function time(value?: string | number) {
    if (!value) return '—'
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function clearSelection() {
    selected.value = ''
    assembly.value = undefined
    latest.value = []
    history.value = []
    operations.value = []
    historyTotal.value = 0
}

async function run(action: () => Promise<unknown>) {
    busy.value = true
    error.value = ''
    try {
        await action()
    } catch (failure) {
        if (failure !== 'cancel' && failure !== 'close') {
            error.value = failure instanceof Error ? failure.message : String(failure)
        }
    } finally {
        busy.value = false
    }
}

async function loadDevices() {
    devicesLoading.value = true
    try {
        const result = await deviceService.devices({
            pageNo: page.value,
            pageSize: 20,
            keyword: deviceKeyword.value
        })
        devices.value = result.list
        total.value = Number(result.total)
        const currentVisible = devices.value.some((item) => String(item.id) === selected.value)
        if (currentVisible || (selected.value && selected.value === props.initialDeviceId)) {
            await refresh()
        } else if (devices.value[0]) {
            await select(String(devices.value[0].id))
        } else {
            clearSelection()
        }
    } finally {
        devicesLoading.value = false
    }
}

async function refresh() {
    if (!selected.value) return
    const id = selected.value
    const [view, samples, logs, historyResult] = await Promise.all([
        deviceService.assembly(id),
        deviceService.latest(id),
        deviceService.operations(id),
        deviceService.history(id, historyPage.value, 10)
    ])
    if (id !== selected.value || disposed) return
    assembly.value = view
    latest.value = samples
    operations.value = logs
    history.value = historyResult.list
    historyTotal.value = Number(historyResult.total)
}

async function select(id: string) {
    selected.value = id
    historyPage.value = 1
    latest.value = []
    history.value = []
    operations.value = []
    assembly.value = undefined
    await refresh()
}

async function searchDevices() {
    page.value = 1
    await loadDevices()
}

async function create() {
    const { value } = await ElMessageBox.prompt(t('scada.name'), t('scada.create'), {
        inputValidator: (value) => Boolean(value?.trim())
    })
    const asset = await deviceService.createDevice(value.trim())
    page.value = 1
    deviceKeyword.value = ''
    await loadDevices()
    await select(String(asset.id))
}

function configure() {
    if (!assembly.value) return
    configText.value = JSON.stringify(
        { ...assembly.value.configuration, expectedRevision: assembly.value.revision },
        null,
        2
    )
    configVisible.value = true
}

async function save() {
    // 配置整段保存：`expectedRevision` 随内容一起提交，后端据此做乐观锁。
    await deviceService.saveAssembly(selected.value, JSON.parse(configText.value))
    configVisible.value = false
    ElMessage.success(t('scada.saved'))
    await refresh()
}

async function publish() {
    // 标识不传：新模型由标题派生，已有模型由服务端的键判定沿用 —— 传什么都不影响落库值。
    // 只有「标题转写不出字母数字」需要在这里拦住，交给服务端只会得到一句 400。
    if (!modelKey.value) throw new Error(t('scada.modelTitleRequired'))
    const document = JSON.stringify(JSON.parse(modelText.value))
    const model = await deviceService.publishModel(document)
    ElMessage.success(t('scada.modelPublished') + model.id)
    modelVisible.value = false
}

async function read() {
    await deviceService.read(selected.value)
    await refresh()
}

async function stop() {
    await ElMessageBox.confirm(t('scada.stopConfirm'), selectedName.value, { type: 'warning' })
    await deviceService.stop(selected.value)
    ElMessage.success(t('scada.stopped'))
    await refresh()
}

async function write(sample: DeviceSampleView) {
    const { value } = await ElMessageBox.prompt(t('scada.writeValue'), sample.key, {
        inputValue: JSON.stringify(sample.value)
    })
    const input = JSON.parse(value)
    await ElMessageBox.confirm(t('scada.writeConfirm'), sample.key, { type: 'warning' })
    const result = await deviceService.write(selected.value, sample, input)
    ElMessage.info(result.state)
    await refresh()
}

async function remove() {
    await ElMessageBox.confirm(t('scada.deleteConfirm'), selectedName.value, { type: 'warning' })
    await deviceService.removeDevice(selected.value)
    clearSelection()
    await loadDevices()
}

function handleMore(command: string) {
    if (command === 'configure') configure()
    if (command === 'publish') modelVisible.value = true
    if (command === 'delete') void run(remove)
}

async function poll() {
    if (!busy.value && !configVisible.value && !modelVisible.value) {
        try {
            await refresh()
        } catch (failure) {
            error.value = failure instanceof Error ? failure.message : String(failure)
        }
    }
}

// 页面隐藏/KeepAlive 停用时自动停表，恢复可见补一轮；慢接口不会叠出并发请求。
useVisibilityPolling({ callback: poll, intervalMs: 5000, immediate: false })

let disposed = false
let initializing = true

onMounted(async () => {
    await run(loadDevices)
    initializing = false
})
watch(
    () => props.initialDeviceId,
    (id) => {
        if (id && id !== selected.value) {
            void run(() => select(id))
        }
    }
)
watch(
    () => props.initialTab,
    (value) => {
        if (value && tabs.includes(value)) {
            tab.value = value
        }
    }
)
watch([selected, tab], ([id, value]) => {
    emit('context', { deviceId: id, tab: value, replace: initializing })
})

onBeforeUnmount(() => {
    disposed = true
})
</script>

<template>
    <section class="device-console" :aria-busy="busy">
        <header class="console-header">
            <div class="heading-copy">
                <h1>{{ t('scada.devices') }}</h1>
                <span class="console-scope">{{ t('scada.consoleEyebrow') }}</span>
            </div>
            <div class="header-actions">
                <span v-if="busy" class="sync-state" role="status">
                    <ElIcon class="is-loading">
                        <Loading />
                    </ElIcon>
                    {{ t('scada.syncing') }}
                </span>
                <ElButton :icon="Plus" type="primary" @click="run(create)">{{
                    t('scada.create')
                }}</ElButton>
                <ElTooltip :content="t('scada.refresh')" placement="bottom">
                    <ElButton :icon="Refresh" :aria-label="t('scada.refresh')" :disabled="devicesLoading"
                        @click="run(loadDevices)" />
                </ElTooltip>
            </div>
        </header>

        <div class="runtime-band" :aria-label="t('scada.runtimeSummary')">
            <div class="band-cell band-identity">
                <span class="band-label">{{ t('scada.devices') }}</span>
                <span class="band-value band-name">{{ selectedName || t('scada.unselected') }}</span>
                <span v-if="selected" class="band-sub mono">{{ t('scada.id') }} {{ selected }}</span>
            </div>
            <div class="band-cell">
                <span class="band-label">{{ t('scada.collectionStatus') }}</span>
                <span class="band-value state-value" :class="`is-${collectionState.tone}`">
                    <i />
                    {{ collectionState.label }}
                </span>
                <span v-if="assembly" class="band-sub mono">
                    {{ t('scada.revision') }} {{ assembly.revision }}
                </span>
            </div>
            <div class="band-cell">
                <span class="band-label">{{ t('scada.lastSample') }}</span>
                <span class="band-value mono">{{ selected ? time(lastSample?.sampledAt) : '—' }}</span>
                <span class="band-sub">
                    {{ t('scada.livePointCount') }} {{ selected ? latest.length : '—' }}
                </span>
            </div>
            <div class="band-cell">
                <span class="band-label">{{ t('scada.points') }}</span>
                <span class="band-value">
                    <template v-if="selected">{{ healthyPointCount }}/{{ configuredPointCount }}</template>
                    <template v-else>—</template>
                </span>
                <span class="band-sub">
                    <span class="band-alert" :class="{ 'is-alert': abnormalPointCount > 0 }">
                        <i v-if="abnormalPointCount > 0" />
                        {{ selected ? `${abnormalPointCount} ${t('scada.qualityAbnormal')}` : '—' }}
                    </span>
                </span>
            </div>
            <div class="band-cell band-total">
                <span class="band-label">{{ t('scada.deviceCount') }}</span>
                <span class="band-value mono">{{ total }}</span>
                <span class="band-sub">{{ t('scada.devicesUnit') }}</span>
            </div>
        </div>

        <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

        <div class="device-layout">
            <aside class="device-rail">
                <header class="rail-heading">
                    <strong>{{ t('scada.deviceList') }}</strong>
                    <span class="rail-count mono">{{ total }}</span>
                    <ElButton :icon="Plus" text :aria-label="t('scada.create')" @click="run(create)" />
                </header>
                <div class="device-search">
                    <ElInput v-model="deviceKeyword" clearable :placeholder="t('scada.searchPlaceholder')"
                        :aria-label="t('scada.searchPlaceholder')" :prefix-icon="Search"
                        @keyup.enter="run(searchDevices)" @clear="run(searchDevices)" />
                </div>
                <div v-loading="devicesLoading" element-loading-background="transparent" class="device-list">
                    <button v-for="item in devices" :key="item.id" type="button" class="device-item"
                        :class="{ 'is-selected': String(item.id) === selected }"
                        @click="run(() => select(String(item.id)))">
                        <span class="device-item-copy">
                            <strong>{{ item.name }}</strong>
                            <small class="mono">{{ t('scada.id') }} {{ item.id }}</small>
                        </span>
                    </button>
                    <ElEmpty v-if="!devicesLoading && !devices.length" :description="t('scada.noDevices')"
                        :image-size="68" />
                </div>
                <footer class="rail-footer">
                    <ElPagination v-model:current-page="page" :total="total" :page-size="20" layout="prev, pager, next"
                        size="small" background @current-change="run(loadDevices)" />
                </footer>
            </aside>

            <main class="device-detail">
                <template v-if="selected && assembly">
                    <header class="detail-header">
                        <div class="asset-identity">
                            <div>
                                <div class="asset-title">
                                    <h2>{{ selectedName }}</h2>
                                    <span class="state-value" :class="`is-${collectionState.tone}`">
                                        <i />
                                        {{ collectionState.label }}
                                    </span>
                                </div>
                                <p>
                                    {{ t('scada.id') }} <code>{{ selected }}</code>
                                    <span>·</span>
                                    {{ t('scada.revision') }} <code>{{ assembly.revision }}</code>
                                </p>
                            </div>
                        </div>
                        <div class="detail-actions">
                            <ElButton :icon="Refresh" :loading="busy" @click="run(read)">{{
                                t('scada.read')
                            }}</ElButton>
                            <ElButton v-if="assembly.configuration.enabled" :icon="VideoPause" plain type="danger"
                                @click="run(stop)">{{ t('scada.stop') }}</ElButton>
                            <ElDropdown trigger="click" @command="handleMore">
                                <ElButton :icon="MoreFilled" :aria-label="t('scada.more')">{{
                                    t('scada.more')
                                }}</ElButton>
                                <template #dropdown>
                                    <ElDropdownMenu>
                                        <ElDropdownItem command="configure">{{ t('scada.configure') }}</ElDropdownItem>
                                        <ElDropdownItem command="publish">{{ t('scada.model') }}</ElDropdownItem>
                                        <ElDropdownItem command="delete" divided>{{
                                            t('scada.delete')
                                        }}</ElDropdownItem>
                                    </ElDropdownMenu>
                                </template>
                            </ElDropdown>
                        </div>
                    </header>

                    <div class="detail-summary">
                        <div>
                            <span>{{ t('scada.lastSample') }}</span>
                            <strong class="mono">{{ time(lastSample?.sampledAt) }}</strong>
                        </div>
                        <div>
                            <span>{{ t('scada.configuredPoints') }}</span>
                            <strong class="mono">{{ configuredPointCount }}</strong>
                        </div>
                        <div>
                            <span>{{ t('scada.healthyPoints') }}</span>
                            <strong class="mono">{{ healthyPointCount }} / {{ latest.length }}</strong>
                        </div>
                        <div>
                            <span>{{ t('scada.abnormalQuality') }}</span>
                            <strong class="mono" :class="{ 'is-alert': abnormalPointCount > 0 }">{{
                                qualitySummary
                            }}</strong>
                        </div>
                    </div>

                    <ElAlert :title="t('scada.bindInDrawing')" type="info" :closable="false" />
                    <ElTabs v-model="tab" class="detail-tabs">
                        <ElTabPane name="live">
                            <template #label>
                                <span class="tab-label">{{ t('scada.live') }}<b class="mono">{{ latest.length
                                }}</b></span>
                            </template>
                            <div class="tab-view">
                                <div class="tab-toolbar">
                                    <div>
                                        <strong>{{ t('scada.live') }}</strong>
                                        <span>{{ latest.length }} {{ t('scada.points') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(read)">{{
                                        t('scada.read')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="latest.length" :data="latest" class="data-table">
                                    <ElTableColumn prop="sample.key" :label="t('scada.property')" min-width="190">
                                        <template #default="{ row }">
                                            <span class="point-key">{{ row.sample.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.value')" min-width="150">
                                        <template #default="{ row }">
                                            <span class="point-value">{{ display(row.sample.value) }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.quality')" width="104">
                                        <template #default="{ row }">
                                            <span class="quality-text"
                                                :class="`is-${qualityLevel(row.sample.quality)}`">
                                                <i />
                                                {{ qualityLabel(row.sample.quality) }}
                                            </span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.time')" min-width="190">
                                        <template #default="{ row }">{{ time(row.sampledAt) }}</template>
                                    </ElTableColumn>
                                    <ElTableColumn width="76" fixed="right" align="right">
                                        <template #default="{ row }">
                                            <ElButton link type="primary" @click="run(() => write(row.sample))">{{
                                                t('scada.write')
                                            }}</ElButton>
                                        </template>
                                    </ElTableColumn>
                                </ElTable>
                                <ElEmpty v-else :description="t('scada.noPoints')" :image-size="96">
                                    <ElButton :icon="Setting" @click="configure">{{ t('scada.configure') }}</ElButton>
                                </ElEmpty>
                            </div>
                        </ElTabPane>

                        <ElTabPane name="history">
                            <template #label>
                                <span class="tab-label">{{ t('scada.history') }}<b class="mono">{{ historyTotal
                                }}</b></span>
                            </template>
                            <div class="tab-view">
                                <div class="tab-toolbar">
                                    <div>
                                        <strong>{{ t('scada.history') }}</strong>
                                        <span>{{ historyTotal }} {{ t('scada.records') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(refresh)">{{
                                        t('scada.refresh')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="history.length" :data="history" class="data-table">
                                    <ElTableColumn prop="sample.key" :label="t('scada.property')" min-width="190">
                                        <template #default="{ row }">
                                            <span class="point-key">{{ row.sample.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.value')" min-width="150">
                                        <template #default="{ row }">
                                            <span class="point-value">{{ display(row.sample.value) }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.quality')" width="104">
                                        <template #default="{ row }">
                                            <span class="quality-text"
                                                :class="`is-${qualityLevel(row.sample.quality)}`">
                                                <i />
                                                {{ qualityLabel(row.sample.quality) }}
                                            </span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.time')" min-width="190">
                                        <template #default="{ row }">{{ time(row.sampledAt) }}</template>
                                    </ElTableColumn>
                                </ElTable>
                                <ElEmpty v-else :description="t('scada.noHistory')" :image-size="96" />
                                <div v-if="historyTotal > 10" class="table-pagination">
                                    <ElPagination v-model:current-page="historyPage" :total="historyTotal"
                                        :page-size="10" layout="prev, pager, next" background
                                        @current-change="run(refresh)" />
                                </div>
                            </div>
                        </ElTabPane>

                        <ElTabPane name="query">
                            <template #label>
                                <span class="tab-label">{{ t('scada.queryGuide') }}</span>
                            </template>
                            <div class="tab-view">
                                <QueryGuidePanel v-if="tab === 'query'" :device-id="selected" />
                            </div>
                        </ElTabPane>

                        <ElTabPane name="operations">
                            <template #label>
                                <span class="tab-label">{{ t('scada.operations') }}<b class="mono">{{ operations.length
                                }}</b></span>
                            </template>
                            <div class="tab-view">
                                <div class="tab-toolbar">
                                    <div>
                                        <strong>{{ t('scada.operations') }}</strong>
                                        <span>{{ operations.length }} {{ t('scada.records') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(refresh)">{{
                                        t('scada.refresh')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="operations.length" :data="operations" class="data-table">
                                    <ElTableColumn prop="key" :label="t('scada.property')" min-width="170">
                                        <template #default="{ row }">
                                            <span class="point-key">{{ row.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn prop="kind" :label="t('scada.kind')" width="96">
                                        <template #default="{ row }">
                                            <span class="mono">{{ row.kind }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.state')" width="120">
                                        <template #default="{ row }">
                                            <span class="op-state mono">{{ row.state }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn prop="requestKey" :label="t('scada.requestKey')" min-width="230">
                                        <template #default="{ row }">
                                            <span class="mono request-key">{{ row.requestKey }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.time')" min-width="190">
                                        <template #default="{ row }">{{ time(row.createdAt) }}</template>
                                    </ElTableColumn>
                                </ElTable>
                                <ElEmpty v-else :description="t('scada.noOperations')" :image-size="96" />
                            </div>
                        </ElTabPane>
                    </ElTabs>
                </template>

                <div v-else-if="selected" class="detail-state" role="status">
                    <ElIcon class="is-loading state-spinner">
                        <Loading />
                    </ElIcon>
                    <strong>{{ t('scada.loadingDevice') }}</strong>
                </div>

                <ElEmpty v-else :description="t('scada.selectDevice')" :image-size="110">
                    <ElButton :icon="Plus" type="primary" @click="run(create)">{{
                        t('scada.create')
                    }}</ElButton>
                </ElEmpty>
            </main>
        </div>

        <ElDialog v-model="configVisible" :title="t('scada.configure')" width="min(880px, 94vw)"
            :close-on-click-modal="false" destroy-on-close>
            <p class="dialog-description">
                {{ selectedName }} · {{ t('scada.revision') }} {{ assembly?.revision }}
            </p>
            <ElInput v-model="configText" class="code-editor" type="textarea" :rows="22" spellcheck="false" />
            <template #footer>
                <ElButton @click="configVisible = false">{{ t('scada.cancel') }}</ElButton>
                <ElButton type="primary" :loading="busy" @click="run(save)">{{ t('scada.save') }}</ElButton>
            </template>
        </ElDialog>

        <ElDialog v-model="modelVisible" :title="t('scada.model')" width="min(880px, 94vw)"
            :close-on-click-modal="false" destroy-on-close>
            <ElForm label-position="top">
                <!-- 标识由标题派生，只读：手填的值会被服务端忽略（见 model-key.mjs 的注释）。 -->
                <ElFormItem :label="t('scada.modelKey')">
                    <ElInput :model-value="modelKey" :placeholder="t('scada.modelKeyHint')" readonly
                        :aria-label="t('scada.modelKey')" />
                    <!-- title 一填就有值，placeholder 永远看不到：说明常显。 -->
                    <div class="model-key-hint">{{ t('scada.modelKeyHint') }}</div>
                </ElFormItem>
                <ElFormItem :label="t('scada.modelJson')">
                    <ElInput v-model="modelText" class="code-editor" type="textarea" :rows="18" spellcheck="false" />
                </ElFormItem>
            </ElForm>
            <template #footer>
                <ElButton @click="modelVisible = false">{{ t('scada.cancel') }}</ElButton>
                <ElButton type="primary" :loading="busy" @click="run(publish)">{{
                    t('scada.save')
                }}</ElButton>
            </template>
        </ElDialog>
    </section>
</template>

<style scoped>
.device-console {
    --console-border: var(--el-border-color);
    --console-border-soft: var(--el-border-color-lighter);
    --console-surface: var(--el-bg-color);
    --console-subtle: var(--el-fill-color-extra-light);
    /* 头两段（标题行、运行概览条）固定，只有下方「设备列表 + 详情」吃剩余高度。
       原来是 grid + 固定 `clamp(620px, calc(100dvh - 236px), 920px)`：在 1165px 高的
       视口里那个 clamp 算到 920px，加上标题行与概览条共 978px，比可用高度多 43px，
       于是整块被父级 `.editor-content` 滚走 —— 页头会跟着滚出视口。 */
    display: flex;
    /* 父级 `.editor-content` 是横向 flex：不写 `flex: 1` 时本块会按内容收缩，
       在 1760 宽的视口里只剩 930px，右边留一条空白。 */
    flex: 1 1 auto;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    gap: 12px;
    min-width: 0;
    overflow: hidden;
}

.device-console > .console-header,
.device-console > .runtime-band,
.device-console > .el-alert {
    flex: 0 0 auto;
}

.mono {
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}

.model-key-hint {
    margin-top: 4px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.console-header,
.header-actions,
.asset-identity,
.asset-title,
.detail-actions,
.tab-toolbar,
.tab-toolbar>div {
    display: flex;
    align-items: center;
}

.console-header {
    justify-content: space-between;
    gap: 16px;
}

.heading-copy {
    display: flex;
    align-items: baseline;
    min-width: 0;
    gap: 12px;
}

h1 {
    margin: 0;
    color: var(--el-text-color-primary);
    font-size: 19px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: 0;
}

.console-scope {
    flex-shrink: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.header-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
}

.header-actions :deep(.el-button) {
    border-radius: 4px;
}

.header-actions :deep(.el-button + .el-button) {
    margin-left: 0;
}

.sync-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

/* ---- 运行状态带 ---- */

.runtime-band {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1.1fr) minmax(0, 1.6fr) minmax(0, 1.1fr) minmax(0,
            0.7fr);
    overflow: hidden;
    border: 1px solid var(--console-border);
    border-radius: 4px;
    background: var(--console-surface);
}

.band-cell {
    position: relative;
    display: grid;
    align-content: center;
    min-width: 0;
    min-height: 58px;
    gap: 3px;
    padding: 9px 14px;
}

.band-cell+.band-cell::before {
    position: absolute;
    top: 10px;
    bottom: 10px;
    left: 0;
    width: 1px;
    background: var(--console-border-soft);
    content: '';
}

.band-label {
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 1.2;
}

.band-value {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.band-sub {
    min-width: 0;
    overflow: hidden;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.band-alert {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--el-text-color-placeholder);
}

.band-alert.is-alert {
    color: var(--el-color-danger);
    font-weight: 600;
}

.band-alert i {
    display: inline-block;
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: 50%;
    background: currentColor;
}

.state-value {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.state-value i {
    display: inline-block;
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: 50%;
    background: currentColor;
}

.state-value.is-running {
    color: var(--el-color-success);
}

.state-value.is-stopped,
.state-value.is-neutral {
    color: var(--el-text-color-secondary);
}

.state-value.is-pending {
    color: var(--el-color-warning);
}

.detail-summary strong.is-alert {
    color: var(--el-color-danger);
}

/* ---- 布局：左栏 + 详情 ---- */

.device-layout {
    display: grid;
    grid-template-columns: 264px minmax(0, 1fr);
    /* 只有列定义时隐式行是 `auto`：行高按内容长（左栏 210 + 详情头/摘要/页签），
       而本块已被 flex 压到 344px，多出的 58px 被 `overflow: hidden` 直接裁掉——
       左栏底部与详情页签一起消失，且没有滚动条提示还有内容。
       显式 `minmax(0, 1fr)` 把行锁在本块高度内，两个子项各自 `min-height: 0` +
       内层 `overflow: auto`，于是溢出发生在该滚的那一块里。 */
    grid-template-rows: minmax(0, 1fr);
    flex: 1 1 auto;
    /* 高度由父级剩余空间决定；`min-height` 只兜底「视口被压得很矮」时左栏还能用。
       写死 `calc(100dvh - 236px)` 会随标题行折行/提示条出现而算错，正是整页滚动的成因。

       这个兜底不能取 420px：运行概览条在窄窗（≤1180px）会折成三行、涨到 138px，
       标题行 + 概览条 + 间距已占掉 194px，1024×768 下剩余空间只有 344px。420 的地板
       会让本块比父级还高——整块被 `.device-console` 的 `overflow: hidden` 从底部裁掉
       76px，设备列表最后几行既滚不到也点不到（实测 console 614px / 可用 538px）。
       240px 是左栏「标题 42 + 搜索 48 + 至少 3 行设备」的最小可用高度，再矮就该让
       内层各自滚动，而不是把整块顶出视口。 */
    height: auto;
    min-height: 240px;
    overflow: hidden;
    border: 1px solid var(--console-border);
    border-radius: 4px;
    background: var(--console-surface);
}

.device-rail {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    border-right: 1px solid var(--console-border);
    background: var(--console-subtle);
}

.rail-heading {
    display: flex;
    align-items: center;
    min-height: 42px;
    gap: 8px;
    padding: 0 8px 0 12px;
    border-bottom: 1px solid var(--console-border);
    background: var(--console-surface);
}

.rail-heading strong {
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;
}

.rail-count {
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.rail-heading :deep(.el-button) {
    width: 26px;
    height: 26px;
    margin-left: auto;
    border-radius: 4px;
}

.device-search {
    padding: 8px;
    border-bottom: 1px solid var(--console-border);
}

.device-search :deep(.el-input__wrapper) {
    border-radius: 4px;
    box-shadow: 0 0 0 1px var(--console-border-soft) inset;
}

/* 列表是全栏唯一可压缩的一段：栏顶 42 + 搜索 48 + 底部分页 44 = 134，
   240px 的左栏地板只给列表留下 106px（约 2 行）。这里若写 120px，
   整栏最小高度变成 254px > 240px，短视口下栏底分页会被栏边裁掉 12px 且滚不到
   （1280×600 实测 rail scrollHeight 255 / clientHeight 243）。 */
.device-list {
    min-height: 90px;
    flex: 1;
    overflow-y: auto;
}

.device-item {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 46px;
    padding: 6px 12px 6px 15px;
    color: var(--el-text-color-regular);
    text-align: left;
    background: transparent;
    border: 0;
    border-bottom: 1px solid var(--console-border-soft);
    border-radius: 0;
    transition:
        color 0.12s ease,
        background 0.12s ease;
}

.device-item::before {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 3px;
    background: transparent;
    content: '';
}

.device-item:hover {
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-light);
}

.device-item.is-selected {
    color: var(--el-text-color-primary);
    background: var(--el-color-primary-light-9);
}

.device-item.is-selected::before {
    background: var(--el-color-primary);
}

.device-item-copy {
    display: grid;
    min-width: 0;
    gap: 3px;
}

.device-item-copy strong,
.device-item-copy small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.device-item-copy strong {
    color: inherit;
    font-size: 13px;
    font-weight: 600;
}

.device-item-copy small {
    color: var(--el-text-color-placeholder);
    font-size: 11px;
}

.device-list :deep(.el-empty) {
    padding: 42px 8px;
}

.rail-footer {
    display: flex;
    justify-content: center;
    min-height: 44px;
    align-items: center;
    padding: 6px 8px;
    border-top: 1px solid var(--console-border);
    background: var(--console-surface);
}

.rail-footer :deep(.el-pagination) {
    flex-wrap: nowrap;
}

.rail-footer :deep(.el-pagination button),
.rail-footer :deep(.el-pager li) {
    border-radius: 3px;
}

/* ---- 详情 ---- */

.device-detail {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    /* 详情是右栏唯一的定高容器：标题行 / 摘要条 / 提示条固定，页签内容自己滚。
       `overflow: hidden` 只是兜底裁剪——真要把固定段挤出可用高度，说明上面又多了一块
       固定件，应该在固定段里处理，而不是让整页滚。 */
    overflow: hidden;
}

.detail-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 64px;
    gap: 16px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--console-border);
}

.asset-identity {
    min-width: 0;
}

.asset-title {
    min-width: 0;
    gap: 10px;
}

.asset-title h2 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--el-text-color-primary);
    font-size: 15px;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.asset-title .state-value {
    flex-shrink: 0;
    font-size: 12px;
    font-weight: 600;
}

.asset-identity p {
    min-width: 0;
    margin-top: 4px;
    overflow: hidden;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.asset-identity p span {
    padding: 0 6px;
    color: var(--el-text-color-placeholder);
}

.asset-identity code {
    color: var(--el-text-color-regular);
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 12px;
}

.detail-actions {
    flex-shrink: 0;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
}

.detail-actions :deep(.el-button) {
    border-radius: 4px;
}

.detail-actions :deep(.el-button + .el-button) {
    margin-left: 0;
}

/* 详情内的摘要条：字段/取值单元格，紧凑排版 */

.detail-summary {
    display: grid;
    grid-template-columns: 1.5fr 1fr 1fr 1fr;
    min-height: 50px;
    border-bottom: 1px solid var(--console-border);
    background: var(--console-subtle);
}

.detail-summary>div {
    position: relative;
    display: grid;
    align-content: center;
    min-width: 0;
    gap: 3px;
    padding: 8px 14px;
}

.detail-summary>div+div::before {
    position: absolute;
    top: 10px;
    bottom: 10px;
    left: 0;
    width: 1px;
    background: var(--console-border-soft);
    content: '';
}

.detail-summary span {
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.detail-summary strong {
    min-width: 0;
    overflow: hidden;
    color: var(--el-text-color-primary);
    font-size: 12px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 页签 ---- */

/* 方向由 Element Plus 的 .el-tabs--top 决定（2.10.7 起 column + order:-1，之前是 column-reverse）；
   这里只分配高度，写死某一版的 flex-direction 会在升级后把页签头翻到内容下方。 */
.detail-tabs {
    display: flex;
    min-height: 0;
    flex: 1;
}

.detail-tabs :deep(.el-tabs__header) {
    flex-shrink: 0;
    margin: 0;
    padding: 0 12px;
    border-bottom: 1px solid var(--console-border);
}

.detail-tabs :deep(.el-tabs__nav-wrap::after) {
    display: none;
}

.detail-tabs :deep(.el-tabs__item) {
    height: 38px;
    padding: 0 14px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.detail-tabs :deep(.el-tabs__item.is-active) {
    color: var(--el-color-primary);
    font-weight: 600;
}

.detail-tabs :deep(.el-tabs__active-bar) {
    height: 2px;
}

.detail-tabs :deep(.el-tabs__content) {
    min-height: 0;
    flex: 1;
    overflow: auto;
}

.detail-tabs :deep(.el-tab-pane) {
    min-height: 100%;
}

.tab-label {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
}

.tab-label b {
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    font-weight: 400;
}

.detail-tabs :deep(.el-tabs__item.is-active) .tab-label b {
    color: var(--el-color-primary);
}

.tab-view {
    min-height: 100%;
    padding: 0 12px 12px;
}

.tab-toolbar {
    justify-content: space-between;
    min-height: 44px;
    gap: 12px;
}

.tab-toolbar>div {
    min-width: 0;
    gap: 8px;
}

.tab-toolbar strong {
    color: var(--el-text-color-primary);
    font-size: 13px;
}

.tab-toolbar span {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

/* ---- 表格 ---- */

.data-table {
    width: 100%;
    --el-table-border-color: var(--console-border-soft);
    --el-table-header-bg-color: var(--console-subtle);
    --el-table-row-hover-bg-color: var(--el-fill-color-light);
    --el-table-header-text-color: var(--el-text-color-secondary);
    --el-table-text-color: var(--el-text-color-regular);
    border: 1px solid var(--console-border-soft);
    border-radius: 0;
}

.data-table :deep(th.el-table__cell) {
    height: 34px;
    font-size: 12px;
    font-weight: 600;
}

.data-table :deep(td.el-table__cell) {
    height: 38px;
    font-size: 12px;
}

.data-table :deep(.el-table__cell) {
    padding: 6px 0;
}

.point-key,
.point-value {
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}

.point-key {
    color: var(--el-text-color-primary);
    font-weight: 600;
}

.point-value {
    color: var(--el-color-primary);
}

.quality-text {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
}

.quality-text i {
    display: inline-block;
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: 50%;
    background: currentColor;
}

.quality-text.is-good {
    color: var(--el-color-success);
}

.quality-text.is-bad {
    color: var(--el-color-danger);
    font-weight: 600;
}

.quality-text.is-unknown {
    color: var(--el-color-warning);
}

.op-state {
    color: var(--el-text-color-regular);
    font-size: 12px;
}

.request-key {
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.tab-view :deep(.el-empty) {
    min-height: 340px;
}

.table-pagination {
    display: flex;
    justify-content: flex-end;
    padding-top: 12px;
}

.table-pagination :deep(.el-pagination button),
.table-pagination :deep(.el-pager li) {
    border-radius: 3px;
}

/* ---- 状态与对话框 ---- */

.detail-state {
    display: flex;
    flex: 1;
    min-height: 400px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--el-text-color-secondary);
}

.detail-state strong {
    color: var(--el-text-color-regular);
    font-size: 13px;
}

.state-spinner {
    color: var(--el-color-primary);
    font-size: 22px;
}

/* 未选中设备时的空态：`min-height: 400px` 在 1024×768 下比右栏可用高度（342px）还大，
   整块被 `.device-detail` 裁掉 58px，底部的空态文案跟着消失。空态占满剩余高度即可，
   不需要一个比自己容器还高的地板。 */
.device-detail> :deep(.el-empty) {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
}

.dialog-description {
    margin: -4px 0 14px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.code-editor :deep(textarea) {
    color: var(--el-text-color-primary);
    border-radius: 4px;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 12px;
    line-height: 1.65;
    tab-size: 2;
}

/* ---- 响应式 ---- */

@media (max-width: 1180px) {
    .runtime-band {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .band-cell:nth-child(4)::before {
        display: none;
    }

    .band-cell:nth-child(n + 4) {
        border-top: 1px solid var(--console-border-soft);
    }

    .detail-header {
        align-items: flex-start;
        flex-direction: column;
        gap: 10px;
    }

    .detail-actions {
        justify-content: flex-start;
    }

    .detail-summary {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .detail-summary>div:nth-child(3)::before {
        display: none;
    }

    .detail-summary>div:nth-child(n + 3) {
        border-top: 1px solid var(--console-border-soft);
    }
}

@media (max-width: 860px) {
    .console-header {
        align-items: flex-start;
        flex-direction: column;
    }

    .header-actions {
        justify-content: flex-start;
    }

    .runtime-band {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .band-cell:nth-child(4)::before {
        display: block;
    }

    .band-cell:nth-child(3)::before {
        display: none;
    }

    .band-cell:nth-child(n + 3) {
        border-top: 1px solid var(--console-border-soft);
    }

    .device-layout {
        grid-template-columns: minmax(0, 1fr);
        /* 窄屏改成上下两段、整块允许随内容长：这里不能沿用单行 1fr。 */
        grid-template-rows: auto auto;
        height: auto;
        max-height: none;
    }

    .device-rail {
        height: 340px;
        border-right: 0;
        border-bottom: 1px solid var(--console-border);
    }

    .device-detail {
        min-height: 560px;
    }
}

@media (max-width: 560px) {
    .device-console {
        gap: 10px;
    }

    h1 {
        font-size: 17px;
    }

    .heading-copy {
        align-items: flex-start;
        flex-direction: column;
        gap: 2px;
    }

    .header-actions {
        width: 100%;
    }

    .header-actions :deep(.el-button) {
        flex: 1 1 auto;
    }

    .runtime-band {
        grid-template-columns: minmax(0, 1fr);
    }

    .band-cell {
        min-height: 0;
        padding: 8px 12px;
    }

    .band-cell+.band-cell::before,
    .band-cell:nth-child(3)::before {
        top: 0;
        right: 12px;
        bottom: auto;
        left: 12px;
        display: block;
        width: auto;
        height: 1px;
    }

    .band-cell:nth-child(n + 2) {
        border-top: 0;
    }

    .detail-header,
    .tab-view {
        padding-right: 10px;
        padding-left: 10px;
    }

    .asset-title {
        align-items: flex-start;
        flex-direction: column;
        gap: 4px;
    }

    .asset-title h2 {
        white-space: normal;
    }

    .detail-actions {
        width: 100%;
    }

    .detail-actions :deep(.el-button) {
        flex: 1 1 calc(50% - 8px);
    }

    .detail-summary {
        grid-template-columns: minmax(0, 1fr);
    }

    .detail-summary>div+div::before,
    .detail-summary>div:nth-child(3)::before {
        top: 0;
        right: 14px;
        bottom: auto;
        left: 14px;
        display: block;
        width: auto;
        height: 1px;
    }

    .detail-summary>div:nth-child(n + 2) {
        border-top: 0;
    }

    .detail-tabs :deep(.el-tabs__header) {
        padding: 0 6px;
    }

    .detail-tabs :deep(.el-tabs__item) {
        padding: 0 9px;
    }
}
</style>
