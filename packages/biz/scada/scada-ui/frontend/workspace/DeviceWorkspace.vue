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
import { useVisibilityPolling } from '@zjarlin/ui-foundation/vue/visibility-polling'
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
    <section class="device-console flex flex-[1_1_auto] flex-col h-full min-h-0 min-w-0 gap-[10px] overflow-hidden bp-561:gap-[12px]" :aria-busy="busy">
        <header class="console-header flex shrink-0 flex-col items-start justify-between gap-[16px] bp-861:flex-row bp-861:items-center">
            <div class="heading-copy flex flex-col items-start min-w-0 gap-[2px] bp-561:flex-row bp-561:items-baseline bp-561:gap-[12px]">
                <h1 class="m-0 text-strong text-[17px] font-semibold leading-[1.3] tracking-normal bp-561:text-[19px]">{{ t('scada.devices') }}</h1>
                <span class="console-scope shrink-0 text-muted text-[12px]">{{ t('scada.consoleEyebrow') }}</span>
            </div>
            <div class="header-actions flex flex-wrap items-center justify-start gap-[8px] w-full bp-561:w-auto bp-861:justify-end">
                <span v-if="busy" class="sync-state inline-flex items-center gap-[6px] text-muted text-[12px]" role="status">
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

        <div class="runtime-band shrink-0 grid grid-cols-[minmax(0,1fr)] overflow-hidden border border-[var(--el-border-color)] rounded-[4px] bg-surface bp-561:grid-cols-[repeat(2,minmax(0,1fr))] bp-861:grid-cols-[repeat(3,minmax(0,1fr))] bp-1181:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,0.7fr)]" :aria-label="t('scada.runtimeSummary')">
            <div class="band-cell band-identity relative grid content-center min-w-0 min-h-0 gap-[3px] px-[12px] py-[8px] bp-561:min-h-[58px] bp-561:px-[14px] bp-561:py-[9px] bp-561:[&:nth-child(n+3)]:border-t bp-561:[&:nth-child(3)]:before:hidden bp-561:[&:nth-child(4)]:before:block bp-861:[&:nth-child(3)]:border-t-0 bp-861:[&:nth-child(n+4)]:border-t bp-861:[&:nth-child(3)]:before:block bp-861:[&:nth-child(4)]:before:hidden bp-1181:[&:nth-child(n+3)]:border-t-0 bp-1181:[&:nth-child(4)]:before:block">
                <span class="band-label text-muted text-[11px] leading-[1.2]">{{ t('scada.devices') }}</span>
                <span class="band-value band-name inline-flex items-center min-w-0 overflow-hidden text-strong text-[13px] font-semibold leading-[1.3] text-ellipsis whitespace-nowrap">{{ selectedName || t('scada.unselected') }}</span>
                <span v-if="selected" class="band-sub min-w-0 overflow-hidden text-placeholder text-[11px] leading-[1.2] text-ellipsis whitespace-nowrap font-code">{{ t('scada.id') }} {{ selected }}</span>
            </div>
            <div class="band-cell relative grid content-center min-w-0 min-h-0 gap-[3px] px-[12px] py-[8px] bp-561:min-h-[58px] bp-561:px-[14px] bp-561:py-[9px] bp-561:[&:nth-child(n+3)]:border-t bp-561:[&:nth-child(3)]:before:hidden bp-561:[&:nth-child(4)]:before:block bp-861:[&:nth-child(3)]:border-t-0 bp-861:[&:nth-child(n+4)]:border-t bp-861:[&:nth-child(3)]:before:block bp-861:[&:nth-child(4)]:before:hidden bp-1181:[&:nth-child(n+3)]:border-t-0 bp-1181:[&:nth-child(4)]:before:block">
                <span class="band-label text-muted text-[11px] leading-[1.2]">{{ t('scada.collectionStatus') }}</span>
                <span class="band-value state-value inline-flex items-center gap-[6px] min-w-0 overflow-hidden text-strong text-[13px] font-semibold leading-[1.3] text-ellipsis whitespace-nowrap [&.is-running]:text-success [&.is-stopped]:text-muted [&.is-neutral]:text-muted [&.is-pending]:text-warning" :class="`is-${collectionState.tone}`">
                    <i class="inline-block w-[7px] h-[7px] shrink-0 rounded-full bg-current" />
                    {{ collectionState.label }}
                </span>
                <span v-if="assembly" class="band-sub min-w-0 overflow-hidden text-placeholder text-[11px] leading-[1.2] text-ellipsis whitespace-nowrap font-code">
                    {{ t('scada.revision') }} {{ assembly.revision }}
                </span>
            </div>
            <div class="band-cell relative grid content-center min-w-0 min-h-0 gap-[3px] px-[12px] py-[8px] bp-561:min-h-[58px] bp-561:px-[14px] bp-561:py-[9px] bp-561:[&:nth-child(n+3)]:border-t bp-561:[&:nth-child(3)]:before:hidden bp-561:[&:nth-child(4)]:before:block bp-861:[&:nth-child(3)]:border-t-0 bp-861:[&:nth-child(n+4)]:border-t bp-861:[&:nth-child(3)]:before:block bp-861:[&:nth-child(4)]:before:hidden bp-1181:[&:nth-child(n+3)]:border-t-0 bp-1181:[&:nth-child(4)]:before:block">
                <span class="band-label text-muted text-[11px] leading-[1.2]">{{ t('scada.lastSample') }}</span>
                <span class="band-value inline-flex items-center min-w-0 overflow-hidden text-strong text-[13px] font-semibold leading-[1.3] text-ellipsis whitespace-nowrap font-code">{{ selected ? time(lastSample?.sampledAt) : '—' }}</span>
                <span class="band-sub min-w-0 overflow-hidden text-placeholder text-[11px] leading-[1.2] text-ellipsis whitespace-nowrap">
                    {{ t('scada.livePointCount') }} {{ selected ? latest.length : '—' }}
                </span>
            </div>
            <div class="band-cell relative grid content-center min-w-0 min-h-0 gap-[3px] px-[12px] py-[8px] bp-561:min-h-[58px] bp-561:px-[14px] bp-561:py-[9px] bp-561:[&:nth-child(n+3)]:border-t bp-561:[&:nth-child(3)]:before:hidden bp-561:[&:nth-child(4)]:before:block bp-861:[&:nth-child(3)]:border-t-0 bp-861:[&:nth-child(n+4)]:border-t bp-861:[&:nth-child(3)]:before:block bp-861:[&:nth-child(4)]:before:hidden bp-1181:[&:nth-child(n+3)]:border-t-0 bp-1181:[&:nth-child(4)]:before:block">
                <span class="band-label text-muted text-[11px] leading-[1.2]">{{ t('scada.points') }}</span>
                <span class="band-value inline-flex items-center min-w-0 overflow-hidden text-strong text-[13px] font-semibold leading-[1.3] text-ellipsis whitespace-nowrap">
                    <template v-if="selected">{{ healthyPointCount }}/{{ configuredPointCount }}</template>
                    <template v-else>—</template>
                </span>
                <span class="band-sub min-w-0 overflow-hidden text-placeholder text-[11px] leading-[1.2] text-ellipsis whitespace-nowrap">
                    <span class="band-alert inline-flex items-center gap-[5px] text-placeholder [&.is-alert]:text-danger [&.is-alert]:font-semibold" :class="{ 'is-alert': abnormalPointCount > 0 }">
                        <i v-if="abnormalPointCount > 0" class="inline-block w-[7px] h-[7px] shrink-0 rounded-full bg-current" />
                        {{ selected ? `${abnormalPointCount} ${t('scada.qualityAbnormal')}` : '—' }}
                    </span>
                </span>
            </div>
            <div class="band-cell band-total relative grid content-center min-w-0 min-h-0 gap-[3px] px-[12px] py-[8px] bp-561:min-h-[58px] bp-561:px-[14px] bp-561:py-[9px] bp-561:[&:nth-child(n+3)]:border-t bp-561:[&:nth-child(3)]:before:hidden bp-561:[&:nth-child(4)]:before:block bp-861:[&:nth-child(3)]:border-t-0 bp-861:[&:nth-child(n+4)]:border-t bp-861:[&:nth-child(3)]:before:block bp-861:[&:nth-child(4)]:before:hidden bp-1181:[&:nth-child(n+3)]:border-t-0 bp-1181:[&:nth-child(4)]:before:block">
                <span class="band-label text-muted text-[11px] leading-[1.2]">{{ t('scada.deviceCount') }}</span>
                <span class="band-value inline-flex items-center min-w-0 overflow-hidden text-strong text-[13px] font-semibold leading-[1.3] text-ellipsis whitespace-nowrap font-code">{{ total }}</span>
                <span class="band-sub min-w-0 overflow-hidden text-placeholder text-[11px] leading-[1.2] text-ellipsis whitespace-nowrap">{{ t('scada.devicesUnit') }}</span>
            </div>
        </div>

        <ElAlert v-if="error" class="shrink-0" :title="error" type="error" :closable="false" show-icon />

        <div class="device-layout grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto] flex-[1_1_auto] h-auto max-h-none min-h-[240px] overflow-hidden border border-[var(--el-border-color)] rounded-[4px] bg-surface bp-861:grid-cols-[264px_minmax(0,1fr)] bp-861:grid-rows-[minmax(0,1fr)]">
            <aside class="device-rail flex min-w-0 min-h-0 flex-col h-[340px] border-b border-b-[var(--el-border-color)] bg-[var(--el-fill-color-extra-light)] bp-861:h-auto bp-861:border-b-0 bp-861:border-r bp-861:border-r-[var(--el-border-color)]">
                <header class="rail-heading flex items-center min-h-[42px] gap-[8px] pl-[12px] pr-[8px] border-b border-[var(--el-border-color)] bg-surface">
                    <strong class="text-strong text-[13px] font-semibold">{{ t('scada.deviceList') }}</strong>
                    <span class="rail-count text-muted text-[11px] font-code">{{ total }}</span>
                    <ElButton :icon="Plus" text :aria-label="t('scada.create')" @click="run(create)" />
                </header>
                <div class="device-search p-[8px] border-b border-[var(--el-border-color)]">
                    <ElInput v-model="deviceKeyword" clearable :placeholder="t('scada.searchPlaceholder')"
                        :aria-label="t('scada.searchPlaceholder')" :prefix-icon="Search"
                        @keyup.enter="run(searchDevices)" @clear="run(searchDevices)" />
                </div>
                <div v-loading="devicesLoading" element-loading-background="transparent" class="device-list min-h-[90px] flex-1 overflow-y-auto">
                    <button v-for="item in devices" :key="item.id" type="button" class="device-item relative flex items-center w-full min-h-[46px] pl-[15px] pr-[12px] py-[6px] text-body text-left bg-transparent border-0 border-b border-line-lighter rounded-none [transition:color_0.12s_ease,background_0.12s_ease] hover:text-strong hover:bg-fill [&.is-selected]:text-strong [&.is-selected]:bg-primary-light-9"
                        :class="{ 'is-selected': String(item.id) === selected }"
                        @click="run(() => select(String(item.id)))">
                        <span class="device-item-copy grid min-w-0 gap-[3px]">
                            <strong class="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-semibold text-inherit">{{ item.name }}</strong>
                            <small class="overflow-hidden text-ellipsis whitespace-nowrap text-placeholder text-[11px] font-code">{{ t('scada.id') }} {{ item.id }}</small>
                        </span>
                    </button>
                    <ElEmpty v-if="!devicesLoading && !devices.length" :description="t('scada.noDevices')"
                        :image-size="68" />
                </div>
                <footer class="rail-footer flex justify-center min-h-[44px] items-center px-[8px] py-[6px] border-t border-[var(--el-border-color)] bg-surface">
                    <ElPagination v-model:current-page="page" :total="total" :page-size="20" layout="prev, pager, next"
                        size="small" background @current-change="run(loadDevices)" />
                </footer>
            </aside>

            <main class="device-detail flex min-w-0 flex-col overflow-hidden min-h-[560px] bp-861:min-h-0">
                <template v-if="selected && assembly">
                    <header class="detail-header flex flex-col items-start justify-between min-h-[64px] gap-[10px] px-[10px] py-[10px] border-b border-[var(--el-border-color)] bp-561:px-[16px] bp-1181:flex-row bp-1181:items-center bp-1181:gap-[16px]">
                        <div class="asset-identity min-w-0">
                            <div>
                                <div class="asset-title flex flex-col items-start min-w-0 gap-[4px] bp-561:flex-row bp-561:items-center bp-561:gap-[10px]">
                                    <h2 class="min-w-0 m-0 overflow-hidden text-strong text-[15px] font-semibold leading-[1.3] text-ellipsis whitespace-normal bp-561:whitespace-nowrap">{{ selectedName }}</h2>
                                    <span class="state-value inline-flex shrink-0 items-center gap-[6px] text-[12px] font-semibold [&.is-running]:text-success [&.is-stopped]:text-muted [&.is-neutral]:text-muted [&.is-pending]:text-warning" :class="`is-${collectionState.tone}`">
                                        <i class="inline-block w-[7px] h-[7px] shrink-0 rounded-full bg-current" />
                                        {{ collectionState.label }}
                                    </span>
                                </div>
                                <p class="min-w-0 mt-[4px] overflow-hidden text-muted text-[12px] text-ellipsis whitespace-nowrap">
                                    {{ t('scada.id') }} <code>{{ selected }}</code>
                                    <span class="px-[6px] text-placeholder">·</span>
                                    {{ t('scada.revision') }} <code>{{ assembly.revision }}</code>
                                </p>
                            </div>
                        </div>
                        <div class="detail-actions flex shrink-0 items-center justify-start flex-wrap gap-[8px] w-full bp-561:w-auto bp-1181:justify-end">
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

                    <div class="detail-summary grid grid-cols-[minmax(0,1fr)] min-h-[50px] border-b border-[var(--el-border-color)] bg-[var(--el-fill-color-extra-light)] bp-561:grid-cols-[repeat(2,minmax(0,1fr))] bp-561:[&>div:nth-child(n+3)]:border-t bp-561:[&>div:nth-child(3)]:before:hidden bp-1181:grid-cols-[1.5fr_1fr_1fr_1fr] bp-1181:[&>div:nth-child(n+3)]:border-t-0 bp-1181:[&>div:nth-child(3)]:before:block">
                        <div class="relative grid content-center min-w-0 gap-[3px] px-[14px] py-[8px]">
                            <span class="text-muted text-[11px]">{{ t('scada.lastSample') }}</span>
                            <strong class="min-w-0 overflow-hidden text-strong text-[12px] font-semibold text-ellipsis whitespace-nowrap font-code">{{ time(lastSample?.sampledAt) }}</strong>
                        </div>
                        <div class="relative grid content-center min-w-0 gap-[3px] px-[14px] py-[8px]">
                            <span class="text-muted text-[11px]">{{ t('scada.configuredPoints') }}</span>
                            <strong class="min-w-0 overflow-hidden text-strong text-[12px] font-semibold text-ellipsis whitespace-nowrap font-code">{{ configuredPointCount }}</strong>
                        </div>
                        <div class="relative grid content-center min-w-0 gap-[3px] px-[14px] py-[8px]">
                            <span class="text-muted text-[11px]">{{ t('scada.healthyPoints') }}</span>
                            <strong class="min-w-0 overflow-hidden text-strong text-[12px] font-semibold text-ellipsis whitespace-nowrap font-code">{{ healthyPointCount }} / {{ latest.length }}</strong>
                        </div>
                        <div class="relative grid content-center min-w-0 gap-[3px] px-[14px] py-[8px]">
                            <span class="text-muted text-[11px]">{{ t('scada.abnormalQuality') }}</span>
                            <strong class="min-w-0 overflow-hidden text-strong text-[12px] font-semibold text-ellipsis whitespace-nowrap font-code [&.is-alert]:text-danger" :class="{ 'is-alert': abnormalPointCount > 0 }">{{
                                qualitySummary
                            }}</strong>
                        </div>
                    </div>

                    <ElAlert :title="t('scada.bindInDrawing')" type="info" :closable="false" />
                    <ElTabs v-model="tab" class="detail-tabs flex min-h-0 flex-1">
                        <ElTabPane name="live">
                            <template #label>
                                <span class="tab-label inline-flex items-baseline gap-[6px]">{{ t('scada.live') }}<b class="text-placeholder text-[11px] font-normal font-code">{{ latest.length
                                }}</b></span>
                            </template>
                            <div class="tab-view min-h-[100%] px-[10px] pb-[12px] bp-561:px-[12px]">
                                <div class="tab-toolbar flex items-center justify-between min-h-[44px] gap-[12px]">
                                    <div class="flex items-center min-w-0 gap-[8px]">
                                        <strong class="text-strong text-[13px]">{{ t('scada.live') }}</strong>
                                        <span class="text-muted text-[12px]">{{ latest.length }} {{ t('scada.points') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(read)">{{
                                        t('scada.read')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="latest.length" :data="latest" class="data-table w-full border border-line-lighter rounded-none [--el-table-border-color:var(--el-border-color-lighter)] [--el-table-header-bg-color:var(--el-fill-color-extra-light)] [--el-table-row-hover-bg-color:var(--el-fill-color-light)] [--el-table-header-text-color:var(--el-text-color-secondary)] [--el-table-text-color:var(--el-text-color-regular)]">
                                    <ElTableColumn prop="sample.key" :label="t('scada.property')" min-width="190">
                                        <template #default="{ row }">
                                            <span class="point-key text-strong font-semibold font-code">{{ row.sample.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.value')" min-width="150">
                                        <template #default="{ row }">
                                            <span class="point-value text-primary font-code">{{ display(row.sample.value) }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.quality')" width="104">
                                        <template #default="{ row }">
                                            <span class="quality-text inline-flex items-center gap-[6px] text-[12px] [&.is-good]:text-success [&.is-bad]:text-danger [&.is-bad]:font-semibold [&.is-unknown]:text-warning"
                                                :class="`is-${qualityLevel(row.sample.quality)}`">
                                                <i class="inline-block w-[7px] h-[7px] shrink-0 rounded-full bg-current" />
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
                                <span class="tab-label inline-flex items-baseline gap-[6px]">{{ t('scada.history') }}<b class="text-placeholder text-[11px] font-normal font-code">{{ historyTotal
                                }}</b></span>
                            </template>
                            <div class="tab-view min-h-[100%] px-[10px] pb-[12px] bp-561:px-[12px]">
                                <div class="tab-toolbar flex items-center justify-between min-h-[44px] gap-[12px]">
                                    <div class="flex items-center min-w-0 gap-[8px]">
                                        <strong class="text-strong text-[13px]">{{ t('scada.history') }}</strong>
                                        <span class="text-muted text-[12px]">{{ historyTotal }} {{ t('scada.records') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(refresh)">{{
                                        t('scada.refresh')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="history.length" :data="history" class="data-table w-full border border-line-lighter rounded-none [--el-table-border-color:var(--el-border-color-lighter)] [--el-table-header-bg-color:var(--el-fill-color-extra-light)] [--el-table-row-hover-bg-color:var(--el-fill-color-light)] [--el-table-header-text-color:var(--el-text-color-secondary)] [--el-table-text-color:var(--el-text-color-regular)]">
                                    <ElTableColumn prop="sample.key" :label="t('scada.property')" min-width="190">
                                        <template #default="{ row }">
                                            <span class="point-key text-strong font-semibold font-code">{{ row.sample.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.value')" min-width="150">
                                        <template #default="{ row }">
                                            <span class="point-value text-primary font-code">{{ display(row.sample.value) }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.quality')" width="104">
                                        <template #default="{ row }">
                                            <span class="quality-text inline-flex items-center gap-[6px] text-[12px] [&.is-good]:text-success [&.is-bad]:text-danger [&.is-bad]:font-semibold [&.is-unknown]:text-warning"
                                                :class="`is-${qualityLevel(row.sample.quality)}`">
                                                <i class="inline-block w-[7px] h-[7px] shrink-0 rounded-full bg-current" />
                                                {{ qualityLabel(row.sample.quality) }}
                                            </span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.time')" min-width="190">
                                        <template #default="{ row }">{{ time(row.sampledAt) }}</template>
                                    </ElTableColumn>
                                </ElTable>
                                <ElEmpty v-else :description="t('scada.noHistory')" :image-size="96" />
                                <div v-if="historyTotal > 10" class="table-pagination flex justify-end pt-[12px]">
                                    <ElPagination v-model:current-page="historyPage" :total="historyTotal"
                                        :page-size="10" layout="prev, pager, next" background
                                        @current-change="run(refresh)" />
                                </div>
                            </div>
                        </ElTabPane>

                        <ElTabPane name="query">
                            <template #label>
                                <span class="tab-label inline-flex items-baseline gap-[6px]">{{ t('scada.queryGuide') }}</span>
                            </template>
                            <div class="tab-view min-h-[100%] px-[10px] pb-[12px] bp-561:px-[12px]">
                                <QueryGuidePanel v-if="tab === 'query'" :device-id="selected" />
                            </div>
                        </ElTabPane>

                        <ElTabPane name="operations">
                            <template #label>
                                <span class="tab-label inline-flex items-baseline gap-[6px]">{{ t('scada.operations') }}<b class="text-placeholder text-[11px] font-normal font-code">{{ operations.length
                                }}</b></span>
                            </template>
                            <div class="tab-view min-h-[100%] px-[10px] pb-[12px] bp-561:px-[12px]">
                                <div class="tab-toolbar flex items-center justify-between min-h-[44px] gap-[12px]">
                                    <div class="flex items-center min-w-0 gap-[8px]">
                                        <strong class="text-strong text-[13px]">{{ t('scada.operations') }}</strong>
                                        <span class="text-muted text-[12px]">{{ operations.length }} {{ t('scada.records') }}</span>
                                    </div>
                                    <ElButton :icon="Refresh" :loading="busy" text @click="run(refresh)">{{
                                        t('scada.refresh')
                                    }}</ElButton>
                                </div>
                                <ElTable v-if="operations.length" :data="operations" class="data-table w-full border border-line-lighter rounded-none [--el-table-border-color:var(--el-border-color-lighter)] [--el-table-header-bg-color:var(--el-fill-color-extra-light)] [--el-table-row-hover-bg-color:var(--el-fill-color-light)] [--el-table-header-text-color:var(--el-text-color-secondary)] [--el-table-text-color:var(--el-text-color-regular)]">
                                    <ElTableColumn prop="key" :label="t('scada.property')" min-width="170">
                                        <template #default="{ row }">
                                            <span class="point-key text-strong font-semibold font-code">{{ row.key }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn prop="kind" :label="t('scada.kind')" width="96">
                                        <template #default="{ row }">
                                            <span class="font-code">{{ row.kind }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn :label="t('scada.state')" width="120">
                                        <template #default="{ row }">
                                            <span class="op-state text-body text-[12px] font-code">{{ row.state }}</span>
                                        </template>
                                    </ElTableColumn>
                                    <ElTableColumn prop="requestKey" :label="t('scada.requestKey')" min-width="230">
                                        <template #default="{ row }">
                                            <span class="request-key text-muted text-[11px] font-code">{{ row.requestKey }}</span>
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

                <div v-else-if="selected" class="detail-state flex flex-1 min-h-[400px] flex-col items-center justify-center gap-[12px] text-muted" role="status">
                    <ElIcon class="is-loading state-spinner text-primary text-[22px]">
                        <Loading />
                    </ElIcon>
                    <strong class="text-body text-[13px]">{{ t('scada.loadingDevice') }}</strong>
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
            <p class="dialog-description [margin:-4px_0_14px] text-muted text-[12px]">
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
                    <div class="model-key-hint mt-[4px] text-[12px] text-muted">{{ t('scada.modelKeyHint') }}</div>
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
/* composition-allow: Element Plus 的树、页签、分页内部节点没有对应 props；
   概览条 / 摘要条 / 列表选中条的分隔线是伪元素装饰。两类都只能留在 :deep / ::before 里。 */
.header-actions :deep(.el-button) {
  border-radius: 4px;
}
.header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.rail-heading :deep(.el-button) {
  width: 26px;
  height: 26px;
  margin-left: auto;
  border-radius: 4px;
}

.device-search :deep(.el-input__wrapper) {
  border-radius: 4px;
  box-shadow: 0 0 0 1px var(--el-border-color-lighter) inset;
}

.device-list :deep(.el-empty) {
  padding: 42px 8px;
}

.rail-footer :deep(.el-pagination) {
  flex-wrap: nowrap;
}
.rail-footer :deep(.el-pagination button),
.rail-footer :deep(.el-pager li) {
  border-radius: 3px;
}

.detail-actions :deep(.el-button) {
  border-radius: 4px;
}
.detail-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.detail-tabs :deep(.el-tabs__header) {
  flex-shrink: 0;
  margin: 0;
  padding: 0 12px;
  border-bottom: 1px solid var(--el-border-color);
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
.detail-tabs :deep(.el-tabs__item.is-active) .tab-label b {
  color: var(--el-color-primary);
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

.tab-view :deep(.el-empty) {
  min-height: 340px;
}

.table-pagination :deep(.el-pagination button),
.table-pagination :deep(.el-pager li) {
  border-radius: 3px;
}

.device-detail > :deep(.el-empty) {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

.code-editor :deep(textarea) {
  color: var(--el-text-color-primary);
  border-radius: 4px;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  line-height: 1.65;
  tab-size: 2;
}

/* 概览条分隔线：伪元素装饰，选择器保持原样。 */
.band-cell + .band-cell::before {
  position: absolute;
  top: 10px;
  bottom: 10px;
  left: 0;
  width: 1px;
  background: var(--el-border-color-lighter);
  content: '';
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
.device-item.is-selected::before {
  background: var(--el-color-primary);
}

.detail-summary > div + div::before {
  position: absolute;
  top: 10px;
  bottom: 10px;
  left: 0;
  width: 1px;
  background: var(--el-border-color-lighter);
  content: '';
}

@media (max-width: 560px) {
  /* breakpoint-ok: 复用设备工作台既有 560px 窄屏档，只把纵向分隔线改成横向。 */
  .band-cell + .band-cell::before,
  .band-cell:nth-child(3)::before {
    top: 0;
    right: 12px;
    bottom: auto;
    left: 12px;
    display: block;
    width: auto;
    height: 1px;
  }

  .detail-summary > div + div::before,
  .detail-summary > div:nth-child(3)::before {
    top: 0;
    right: 14px;
    bottom: auto;
    left: 14px;
    display: block;
    width: auto;
    height: 1px;
  }

  .header-actions :deep(.el-button) {
    flex: 1 1 auto;
  }

  .detail-actions :deep(.el-button) {
    flex: 1 1 calc(50% - 8px);
  }

  .detail-tabs :deep(.el-tabs__header) {
    padding: 0 6px;
  }

  .detail-tabs :deep(.el-tabs__item) {
    padding: 0 9px;
  }
}
</style>
