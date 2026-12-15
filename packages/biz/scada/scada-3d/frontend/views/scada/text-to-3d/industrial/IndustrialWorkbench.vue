<script setup lang="ts">
import {
    Box, Close, Connection, CopyDocument, Delete, DocumentAdd, Download, Expand, Files, FolderOpened,
    Fold, FullScreen, Grid, MagicStick, Operation, PriceTag, QuestionFilled, Rank, RefreshLeft,
    RefreshRight, SetUp, Tickets, ZoomIn, ZoomOut
} from '@element-plus/icons-vue'
import { canvasIdentity } from '@scada-host/host/identity.ts'
import { EDEN_CLIENT } from '@zjarlin/http/contract'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    emptyIndustrialScene,
    exampleIndustrialScene,
    IndustrialSceneError,
    MAX_DOCUMENT_BYTES,
    parseIndustrialScene,
    validateIndustrialScene,
    type Equipment,
    type IndustrialScene
} from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { generateScene, getGenerationSettings, getProviderModels, saveGenerationModel, type GenerationSettings, type ProviderModel } from '../generation.ts'
import { modelUnavailableInCatalog } from '../model-selection.mjs'
import { text3dMessages } from '../messages.ts'
import {
    addEquipment,
    connectPorts,
    duplicateEquipment,
    EQUIPMENT_PALETTE,
    equipmentPreset,
    removeEquipment,
    removePipeline
} from './authoring.mjs'
import IndustrialViewport from './IndustrialViewport.vue'
import { palettePreview, previewTile } from './palette-preview'
import { industrialCatalog, type IndustrialEntry, type WorkshopAsset } from '../../../../graphics/industrial-symbols/catalog'

const AGENT = 'scadaText3dIndustrial'
const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const request = useService(EDEN_CLIENT)
const props = withDefaults(defineProps<{
    /** 受控场景：宿主传入画面已保存的 3D 场景，编辑结果通过 `update:modelValue` 回写。 */
    modelValue?: IndustrialScene
    assets?: WorkshopAsset[]
    /** 嵌入画面工作台：隐藏生成、示例、下载等独立页动作，场景由宿主随画面保存。 */
    embedded?: boolean
}>(), { embedded: false })
const emit = defineEmits<{
    'update:modelValue': [scene: IndustrialScene]
}>()
const storageKey = `scada.text3d.industrial.v1.${canvasIdentity().tenantId || 'default'}.${canvasIdentity().userId || 'anonymous'}`
const scene = ref<IndustrialScene>(props.modelValue ?? emptyIndustrialScene())
const selectedId = ref('')
const selected = computed(() => scene.value.equipment.find((item) => item.id === selectedId.value))
const pipeline = computed(() => scene.value.pipelines.find((item) => item.id === selectedId.value))
const transformMode = ref<'translate' | 'rotate'>('translate')
const connectMode = ref(false)
const connectFrom = ref<{ equipment: string; port: string } | null>(null)
const workbench = ref<HTMLElement>()
const paletteImage = ref('')
const catalog = computed(() => industrialCatalog(props.assets ?? []))
const palette = computed(() => [
    ...catalog.value.entries.map(symbol => ({ key: symbol.code, type: symbol.definition.type, size: symbol.definition.size, name: symbol.name, symbol, index: -1 })),
    ...EQUIPMENT_PALETTE.map((item, index) => ({ key: item.type, type: item.type, size: item.size, name: t(item.labelKey), symbol: undefined, index }))
])
const gridVisible = ref(scene.value.site.grid ?? true)
watch(() => scene.value.site.grid, grid => { gridVisible.value = grid ?? true })
const labelsVisible = ref(true)
const compact = ref(false)
const sidebarOpen = ref(true)
const inspectorOpen = ref(true)
const usedMedia = computed(() => {
    const ids = new Set(scene.value.pipelines.map(line => line.medium))
    return scene.value.media.filter(medium => ids.has(medium.id))
})
const objectLists = computed(() => [
    {
        name: t('industrialEquipment'), icon: Box, pipes: false,
        items: scene.value.equipment.map(item => ({
            id: item.id, name: item.label || item.id, color: item.color, detail: t(equipmentPreset(item.type).labelKey)
        }))
    },
    {
        name: t('industrialPipelines'), icon: Connection, pipes: true,
        items: scene.value.pipelines.map(item => {
            const medium = usedMedia.value.find(entry => entry.id === item.medium)
            return { id: item.id, name: item.label || item.id, color: medium?.color, detail: medium?.name || item.medium }
        })
    }
])
let resizeObserver: ResizeObserver | undefined
let layoutFrame = 0

function syncPanelLayout() {
    const width = workbench.value?.clientWidth
    if (!width) { return }
    const narrow = width < 768
    if (narrow === compact.value) { return }
    compact.value = narrow
    sidebarOpen.value = !narrow
    inspectorOpen.value = !narrow
}

function selectObject(id: string) {
    selectedId.value = id
    inspectorOpen.value = true
    if (compact.value) { sidebarOpen.value = false }
}

function togglePanel(panel: 'sidebar' | 'inspector') {
    if (panel === 'sidebar') {
        sidebarOpen.value = !sidebarOpen.value
        if (compact.value) { inspectorOpen.value = false }
    } else {
        inspectorOpen.value = !inspectorOpen.value
        if (compact.value) { sidebarOpen.value = false }
    }
}
// 文本草稿在失焦时提交，避免输入被旧值重置，也让一次编辑只占一步撤销。
const draft = ref({ label: '', tag: '' })
watch(selected, (item) => { draft.value = { label: item?.label || '', tag: item?.tag || '' } }, { immediate: true })
const prompt = ref('')
const model = ref('')
const models = ref<ProviderModel[]>([])
const modelUnavailable = computed(() => modelUnavailableInCatalog(model.value, models.value))
const settings = ref<GenerationSettings>()
const viewport = ref<InstanceType<typeof IndustrialViewport>>()
const fileInput = ref<HTMLInputElement>()
const commandsOpen = ref(false)
const commands = ref('')
const error = ref('')
const generating = ref(false)
const history = ref<IndustrialScene[]>([])
let pending: AbortController | undefined
let revision = 0

function showError(cause: unknown) {
    if (cause instanceof IndustrialSceneError) {
        error.value = `${t(cause.code)}${cause.detail ? ` · ${cause.detail}` : ''}`
    } else {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}

function persist() {
    // 提交边界必须是纯 JSON：`scene` 是 Vue 深响应式代理，直接交给宿主会让
    // `structuredClone`（保存、版本历史、Worker）报 DataCloneError，也让宿主
    // 在用户尚未 commit 时看到内部可变状态。
    const snapshot = JSON.parse(JSON.stringify(scene.value)) as IndustrialScene
    if (props.embedded) {
        emit('update:modelValue', snapshot)
        return
    }
    try { localStorage.setItem(storageKey, JSON.stringify(snapshot)) }
    catch { error.value = t('storage') }
}

// 宿主回填（保存响应、版本恢复、重新打开画面）时同步到本地工作副本。
// 用 JSON 比较而不是对象引用：受控组件刚 commit 的新场景会立刻从父级传回，
// 同值回灌不能再清一次历史或重置选中项。
watch(
    () => props.modelValue,
    (value) => {
        if (!props.embedded) { return }
        const next = value ?? emptyIndustrialScene()
        if (JSON.stringify(next) === JSON.stringify(scene.value)) { return }
        scene.value = next
        history.value = []
        commands.value = JSON.stringify(next, null, 2)
        connectMode.value = false
        connectFrom.value = null
        if (!next.equipment.some((item) => item.id === selectedId.value) && !next.pipelines.some((item) => item.id === selectedId.value)) {
            selectedId.value = ''
        }
        nextTick(() => viewport.value?.fit())
    }
)

function commit(value: unknown, fit = false) {
    const next = validateIndustrialScene(value, { allowEmpty: true })
    history.value = [...history.value.slice(-19), scene.value]
    scene.value = next
    revision++
    if (!next.equipment.some((item) => item.id === selectedId.value) && !next.pipelines.some((item) => item.id === selectedId.value)) {
        selectedId.value = ''
    }
    if (connectFrom.value && !next.equipment.some((item) => item.id === connectFrom.value?.equipment)) {
        connectFrom.value = null
    }
    commands.value = JSON.stringify(next, null, 2)
    error.value = ''
    persist()
    if (fit) { nextTick(() => viewport.value?.fit()) }
}

function undo() {
    const previous = history.value.pop()
    if (!previous) { return }
    scene.value = previous
    revision++
    if (!previous.equipment.some((item) => item.id === selectedId.value) && !previous.pipelines.some((item) => item.id === selectedId.value)) {
        selectedId.value = ''
    }
    connectFrom.value = null
    connectMode.value = false
    commands.value = JSON.stringify(previous, null, 2)
    persist()
}

function updateSelected(field: keyof Equipment, value: unknown, axis?: number) {
    if (!selected.value) { return }
    const next = JSON.parse(JSON.stringify(scene.value)) as IndustrialScene
    const item = next.equipment.find((node) => node.id === selectedId.value)!
    if (axis !== undefined) {
        if (field === 'size' && item.symbol) {
            const scale = Number(value) / item.size[axis]
            for (const port of item.ports) { port.at[axis] *= scale }
        }
        (item[field] as unknown as number[])[axis] = Number(value)
    } else {
        Object.assign(item, { [field]: value })
    }
    try { commit(next) } catch (cause) { showError(cause) }
}

function addFromPalette(type: Equipment['type'], symbol?: IndustrialEntry) {
    if (generating.value) { return }
    const preset = equipmentPreset(type)
    const count = scene.value.equipment.filter((item) => item.type === type).length + 1
    try {
        const wasEmpty = scene.value.equipment.length === 0
        const result = addEquipment(scene.value, type, {
            symbol,
            label: `${symbol?.name ?? t(preset.labelKey)} ${count}`,
            tag: `${preset.tagPrefix}-${count}`
        })
        commit(result.scene)
        selectedId.value = result.id
        if (compact.value) { sidebarOpen.value = false }
        inspectorOpen.value = !compact.value
        connectFrom.value = null
        if (wasEmpty) { nextTick(() => viewport.value?.fit()) }
    } catch (cause) { showError(cause) }
}

function duplicateSelected() {
    if (!selected.value) { return }
    try {
        const result = duplicateEquipment(scene.value, selected.value.id, {
            label: `${selected.value.label || selected.value.id} ${t('industrialCopySuffix')}`
        })
        commit(result.scene)
        selectedId.value = result.id
        connectFrom.value = null
    } catch (cause) { showError(cause) }
}

function applyTransform(payload: { id: string; position: [number, number, number]; rotation: number }) {
    const next = JSON.parse(JSON.stringify(scene.value)) as IndustrialScene
    const item = next.equipment.find((node) => node.id === payload.id)
    if (!item) { return }
    item.position = payload.position
    item.rotation = payload.rotation
    try { commit(next) }
    catch (cause) {
        showError(cause)
        nextTick(() => viewport.value?.refresh())
    }
}

function toggleConnect() {
    connectMode.value = !connectMode.value
    connectFrom.value = null
    error.value = ''
}

function chooseTransform(mode: 'translate' | 'rotate') {
    if (connectMode.value) { toggleConnect() }
    transformMode.value = mode
}

function pickPort(equipment: string, port: string) {
    if (!connectMode.value) { connectMode.value = true }
    const from = connectFrom.value
    if (!from) {
        connectFrom.value = { equipment, port }
        error.value = ''
        return
    }
    if (from.equipment === equipment && from.port === port) {
        connectFrom.value = null
        return
    }
    try {
        const result = connectPorts(scene.value, from, { equipment, port })
        commit(result.scene)
        selectedId.value = result.id
        connectFrom.value = null
        connectMode.value = false
    } catch (cause) { showError(cause) }
}

function updateSite(field: 'width' | 'depth', value: number | undefined) {
    if (typeof value !== 'number' || !Number.isFinite(value)) { return }
    const next = JSON.parse(JSON.stringify(scene.value)) as IndustrialScene
    next.site[field] = value
    try { commit(next) } catch (cause) { showError(cause) }
}

// 删除设备时一并删除引用它的管线，避免留下悬空端口。
function removeSelected() {
    const id = selectedId.value
    try {
        if (pipeline.value) { commit(removePipeline(scene.value, id)) }
        else if (selected.value) { commit(removeEquipment(scene.value, id)) }
        connectFrom.value = null
    } catch (cause) { showError(cause) }
}

function applyCommands() {
    try { commit(parseIndustrialScene(commands.value), true) } catch (cause) { showError(cause) }
}

async function generate() {
    if (!prompt.value.trim() || generating.value) { return }
    if (!model.value.trim()) { error.value = t('modelMissing'); return }
    if (modelUnavailable.value) { error.value = t('modelUnavailable', { model: model.value.trim() }); return }
    const controller = new AbortController()
    pending = controller
    const expectedRevision = revision
    generating.value = true
    error.value = ''
    try {
        const current = settings.value || await getGenerationSettings(request, AGENT)
        if (controller.signal.aborted) { return }
        if (current.modelCode !== model.value.trim()) {
            await saveGenerationModel(request, current, model.value.trim(), AGENT)
        }
        settings.value = { ...current, modelCode: model.value.trim() }
        if (controller.signal.aborted) { return }
        const result = await generateScene(request, prompt.value.trim(), scene.value, controller.signal, { agentCode: AGENT, validate: validateIndustrialScene })
        if (!controller.signal.aborted && revision === expectedRevision) { commit(result, true) }
    } catch (cause) {
        if (!controller.signal.aborted) { showError(cause) }
    } finally {
        if (pending === controller) { generating.value = false; pending = undefined }
    }
}

function cancel() {
    pending?.abort()
    pending = undefined
    generating.value = false
}

function download(blob: Blob, suffix: string) {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${scene.value.name.replace(/[^\p{L}\p{N}_-]/gu, '_') || 'plant'}.${suffix}`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportGlb() {
    try {
        const data = await viewport.value?.exportGlb()
        if (data) { download(new Blob([data], { type: 'model/gltf-binary' }), 'glb') }
    } catch (cause) { showError(cause) }
}

function saveScene() {
    download(new Blob([JSON.stringify(scene.value, null, 2)], { type: 'application/json' }), 'plant.json')
}

async function openScene(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) { return }
    try {
        if (file.size > MAX_DOCUMENT_BYTES) { throw new IndustrialSceneError('limit') }
        commit(parseIndustrialScene(await file.text()), true)
    } catch (cause) { showError(cause) }
    finally { input.value = '' }
}

onMounted(async () => {
    syncPanelLayout()
    resizeObserver = new ResizeObserver(() => {
        cancelAnimationFrame(layoutFrame)
        layoutFrame = requestAnimationFrame(syncPanelLayout)
    })
    resizeObserver.observe(workbench.value!)
    if (props.embedded) {
        commands.value = JSON.stringify(scene.value, null, 2)
        return
    }
    try {
        const saved = localStorage.getItem(storageKey)
        if (saved) { scene.value = parseIndustrialScene(saved, { allowEmpty: true }); nextTick(() => viewport.value?.fit()) }
        commands.value = JSON.stringify(scene.value, null, 2)
    } catch (cause) { showError(cause) }
    try {
        settings.value = await getGenerationSettings(request, AGENT)
        model.value = settings.value.modelCode
    } catch (cause) { showError(cause) }
    try { models.value = await getProviderModels(request) }
    catch { models.value = [] }
})
onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    cancelAnimationFrame(layoutFrame)
    cancel()
})
</script>

<template>
    <section ref="workbench" class="industrial-workbench flex flex-col min-w-0 min-h-0 text-strong text-[13px] leading-[1.5]"
        :class="embedded ? 'is-embedded h-full' : 'gap-[10px]'" :aria-label="t('industrialTitle')">
        <header v-if="!embedded" class="topbar flex flex-wrap items-center gap-[8px]">
            <h3 class="m-0 mr-auto flex items-center gap-[8px] text-[16px] font-semibold">
                <el-icon class="text-primary"><Box /></el-icon>{{ t('industrialTitle') }}
                <el-tooltip :content="t('industrialSubtitle')" placement="bottom">
                    <el-button text circle size="small" :icon="QuestionFilled" :aria-label="t('industrialSubtitle')" />
                </el-tooltip>
            </h3>
            <div class="actions flex flex-wrap gap-[6px] [&>button]:ml-0!" :class="{ 'order-1 w-full': compact }">
                <el-button :icon="Files" :class="{ 'flex-1': compact }" :disabled="generating" @click="commit(exampleIndustrialScene(), true)">{{
                    t('industrialExample') }}</el-button>
                <el-button :icon="DocumentAdd" :title="t('clear')" :aria-label="t('clear')" :disabled="generating" @click="commit(emptyIndustrialScene(), true)" />
                <el-button :icon="FolderOpened" :title="t('open')" :aria-label="t('open')" :disabled="generating" @click="fileInput?.click()" />
                <el-button :icon="Download" :title="t('save')" :aria-label="t('save')" @click="saveScene" />
            </div>
            <el-button :icon="Download" type="primary" :disabled="!scene.equipment.length" @click="exportGlb">{{ t('export') }}</el-button>
        </header>
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon role="alert" />
        <div class="workspace relative flex min-w-0 overflow-hidden bg-surface"
            :class="embedded ? 'flex-1 min-h-0' : 'h-[clamp(540px,calc(100dvh-160px),1100px)] border border-solid border-line rounded-[6px]'">
            <aside v-show="sidebarOpen" class="sidebar flex flex-col shrink-0 box-border w-[276px] max-w-full bg-surface border-r border-r-solid border-line overflow-y-auto [scrollbar-width:thin] [&>*]:shrink-0"
                :class="{ 'absolute inset-y-0 left-0 z-5 shadow-dark': compact }">
                <div class="palette-heading flex items-center gap-[7px] px-[14px] h-[44px] border-b border-b-solid border-line">
                    <el-icon :size="16" class="text-primary"><Box /></el-icon>
                    <strong class="text-[14px]">{{ t('industrialPalette') }}</strong>
                    <span class="text-[11px] font-code text-muted">{{ palette.length }}</span>
                    <el-tooltip :content="t('industrialPaletteHint')" placement="bottom">
                        <el-button text circle size="small" :icon="QuestionFilled" :aria-label="t('industrialPaletteHint')" />
                    </el-tooltip>
                    <el-button v-if="compact" text class="ml-auto!" :icon="Close" :aria-label="t('industrialClose')" @click="sidebarOpen = false" />
                </div>
                <el-alert v-if="catalog.errors.length" :title="t('invalidSymbols', { names: catalog.errors.join(', ') })" type="error" />
                <div class="palette-grid grid grid-cols-2 gap-[6px] p-[10px]" :style="{ '--palette-image': `url(${paletteImage})` }">
                    <button v-for="item in palette" :key="item.key" type="button" :data-symbol-code="item.symbol?.code"
                        class="palette-item flex items-center gap-[6px] min-w-0 min-h-[48px] p-[4px] rounded-[5px] border border-solid border-line-lighter bg-fill text-strong text-left cursor-pointer transition-colors hover:border-primary-light-5 hover:bg-primary-light-9 focus-visible:outline-primary disabled:opacity-50 disabled:cursor-not-allowed"
                        :disabled="generating" :title="`${item.name} · ${item.size.join(' × ')} m`" @click="addFromPalette(item.type, item.symbol)">
                        <img v-if="item.symbol" class="w-[40px] h-[40px] shrink-0 object-contain" :src="item.symbol.thumbnail" alt="" />
                        <span v-else aria-hidden="true" class="block w-[40px] h-[40px] shrink-0 [background-image:var(--palette-image)]" :style="previewTile(item.index)" />
                        <span class="min-w-0 text-[12px] leading-[1.35] font-medium [overflow-wrap:anywhere]">{{ item.name }}
                            <small class="block mt-[2px] font-code text-[10px] text-muted">{{ item.size[0] }}×{{ item.size[2] }} m</small>
                        </span>
                    </button>
                </div>
                <div v-for="list in objectLists" :key="list.name" class="px-[10px] py-[6px] border-t border-t-solid border-line">
                    <div class="object-heading flex items-center gap-[7px] min-h-[30px] px-[4px]">
                        <el-icon :size="15" class="text-muted"><component :is="list.icon" /></el-icon>
                        <strong>{{ list.name }}</strong><span class="ml-auto text-muted font-code text-[11px]">{{ list.items.length }}</span>
                    </div>
                    <div class="object-list overflow-y-auto max-h-[180px] [scrollbar-width:thin]" :class="{ pipes: list.pipes }">
                        <button v-for="item in list.items" :key="item.id" type="button" :title="item.name" :aria-pressed="selectedId === item.id"
                            class="flex w-full items-center gap-[8px] px-[8px] h-[31px] rounded-[4px] border-0 cursor-pointer text-left text-[12px] focus-visible:outline-primary"
                            :class="selectedId === item.id ? 'selected bg-primary-light-9 text-primary' : 'bg-transparent text-body hover:bg-fill'"
                            @click="selectObject(item.id)">
                            <span class="swatch w-[9px] h-[9px] shrink-0 rounded-[2px] ring-1 ring-inset ring-black/8" :style="{ background: item.color }" />
                            <span class="truncate">{{ item.name }}</span><small class="ml-auto text-muted text-[11px] truncate max-w-[42%] shrink-0">{{ item.detail }}</small>
                        </button>
                    </div>
                </div>
                <div class="site-row grid grid-cols-2 gap-[8px] px-[14px] py-[12px] text-[12px] text-body border-t border-t-solid border-line">
                    <label v-for="field in (['width', 'depth'] as const)" :key="field" class="flex flex-col gap-[4px] min-w-0">
                        {{ t(field === 'width' ? 'industrialSiteWidth' : 'industrialSiteDepth') }}
                        <el-input-number :model-value="scene.site[field]" class="w-full!" :min="1" :max="1000" :step="5" size="small"
                            :disabled="generating" @change="updateSite(field, $event)" />
                    </label>
                </div>
                <div v-if="!embedded" class="flex flex-col gap-[8px] p-[14px] border-t border-t-solid border-line">
                    <label for="industrial-prompt">{{ t('prompt') }}</label>
                    <el-input id="industrial-prompt" v-model="prompt" type="textarea" :rows="5" :maxlength="4000"
                        :placeholder="t('industrialPlaceholder')" :disabled="generating" />
                    <label for="industrial-model">{{ t('model') }}</label>
                    <el-select id="industrial-model" v-model="model" filterable allow-create default-first-option
                        :disabled="generating" :aria-label="t('model')">
                        <el-option v-for="item in models" :key="item.id" :label="item.id" :value="item.id" />
                    </el-select>
                    <el-alert v-if="modelUnavailable" type="warning" :closable="false" show-icon role="alert"
                        :title="t('modelUnavailable', { model: model.trim() })" />
                    <el-button v-if="!generating" :icon="MagicStick" type="primary" :disabled="!prompt.trim() || modelUnavailable" @click="generate">{{
                        t('generate') }}</el-button>
                    <el-button v-else @click="cancel">{{ t('cancel') }}</el-button>
                    <p v-if="generating" role="status">{{ t('generating') }}</p>
                </div>
            </aside>
            <main class="stage flex flex-1 flex-col min-w-0 min-h-0">
                <div class="stage-toolbar flex flex-wrap items-center gap-[4px] shrink-0 box-border min-h-[44px] py-[5px] px-[8px] border-b border-b-solid border-line [&>button]:ml-0! [&>button]:px-[8px]! [&>button]:h-[32px]!">
                    <el-button text :icon="sidebarOpen ? Fold : Expand" :aria-label="t('industrialSymbols')" :title="t('industrialSymbols')"
                        :aria-expanded="sidebarOpen" @click="togglePanel('sidebar')" />
                    <el-button text :icon="RefreshLeft" :title="t('undo')" :aria-label="t('undo')" :disabled="!history.length || generating" @click="undo">
                        <span class="sr-only">{{ t('undo') }}</span>
                    </el-button>
                    <div class="flex gap-[2px] p-[2px] rounded-[6px] bg-fill [&>button]:ml-0! [&>button]:px-[8px]! [&>button]:h-[26px]!">
                        <el-button v-for="mode in (['translate', 'rotate'] as const)" :key="mode" text :icon="mode === 'translate' ? Rank : RefreshRight"
                            :type="!connectMode && transformMode === mode ? 'primary' : ''" :bg="!connectMode && transformMode === mode"
                            :aria-pressed="!connectMode && transformMode === mode" :title="t(mode === 'translate' ? 'industrialMove' : 'industrialRotate')"
                            :disabled="!selected" @click="chooseTransform(mode)">
                            <span :class="compact ? 'sr-only' : 'text-[12px]'">{{ t(mode === 'translate' ? 'industrialMove' : 'industrialRotate') }}</span>
                        </el-button>
                        <el-button text :icon="Connection" :type="connectMode ? 'primary' : ''" :bg="connectMode" :aria-pressed="connectMode"
                            :title="t('industrialConnect')" :disabled="!scene.equipment.length" @click="toggleConnect">
                            <span :class="compact ? 'sr-only' : 'text-[12px]'">{{ t('industrialConnect') }}</span>
                        </el-button>
                    </div>
                    <div class="flex-1" />
                    <el-button text :icon="Grid" :title="t('industrialGrid')" :aria-label="t('industrialGrid')" :aria-pressed="gridVisible"
                        :type="gridVisible ? 'primary' : ''" @click="gridVisible = !gridVisible" />
                    <el-button text :icon="PriceTag" :title="t('industrialLabels')" :aria-label="t('industrialLabels')" :aria-pressed="labelsVisible"
                        :type="labelsVisible ? 'primary' : ''" @click="labelsVisible = !labelsVisible" />
                    <el-button text :icon="Tickets" :title="t(commandsOpen ? 'hide' : 'commands')" :aria-expanded="commandsOpen"
                        :type="commandsOpen ? 'primary' : ''" @click="commandsOpen = !commandsOpen">
                        <span :class="compact ? 'sr-only' : 'text-[12px]'">{{ t(commandsOpen ? 'hide' : 'commands') }}</span>
                    </el-button>
                    <el-button v-if="selected || pipeline" text :icon="SetUp" :title="t('industrialProperties')" :aria-label="t('industrialProperties')"
                        :aria-expanded="inspectorOpen" :type="inspectorOpen ? 'primary' : ''" @click="togglePanel('inspector')" />
                </div>
                <div v-if="connectMode" class="connect-state px-[12px] py-[5px] bg-primary-light-9 text-primary text-[12px] break-all" role="status">
                    {{ connectFrom ? t('industrialConnectStart', { equipment: connectFrom.equipment, port: connectFrom.port }) : t('industrialConnectHint') }}
                </div>
                <div class="canvas-area relative flex-1 min-h-0 overflow-hidden">
                    <IndustrialViewport ref="viewport" :document="scene" :selected-id="selectedId" :label="t('preview')"
                        :transform-mode="connectMode ? 'none' : (selected ? transformMode : 'none')"
                        :show-ports="connectMode" :connect-from="connectFrom" :grid="gridVisible" :labels="labelsVisible"
                        @ready="paletteImage = palettePreview($event)" @select="selectObject" @error="error = $event" @transform="applyTransform"
                        @port="pickPort($event.equipment, $event.port)" />
                    <div v-if="!scene.equipment.length" class="empty-hint absolute inset-0 grid place-items-center pointer-events-none">
                        <span class="text-[13px] rounded-[5px] py-[5px] px-[12px] bg-surface/90 text-body">{{ t('industrialEmpty') }}</span>
                    </div>
                    <div class="absolute bottom-[12px] right-[12px] flex items-center bg-surface rounded-[6px] shadow-light p-[2px] [&>button]:ml-0! [&>button]:w-[32px]! [&>button]:p-0!">
                        <el-button text :icon="ZoomOut" :title="t('industrialZoomOut')" :aria-label="t('industrialZoomOut')" @click="viewport?.zoom(false)" />
                        <el-button text :icon="ZoomIn" :title="t('industrialZoomIn')" :aria-label="t('industrialZoomIn')" @click="viewport?.zoom(true)" />
                        <el-button text :icon="FullScreen" :title="t('fit')" :aria-label="t('fit')" @click="viewport?.fit()" />
                    </div>
                </div>
                <div v-if="commandsOpen" class="commands-panel flex flex-col items-end gap-[8px] p-[10px] overflow-y-auto max-h-[46%] [&_textarea]:font-code">
                    <el-input v-model="commands" :aria-label="t('commands')" type="textarea" :rows="7"
                        :disabled="generating" />
                    <el-button size="small" type="primary" :disabled="generating" @click="applyCommands">{{ t('apply') }}</el-button>
                </div>
                <footer class="flex items-center shrink-0 min-h-[32px] px-[12px] gap-[12px] text-body text-[12px] border-t border-t-solid border-line">
                    <span class="whitespace-nowrap">{{ t('industrialCount', { equipment: scene.equipment.length, pipelines: scene.pipelines.length }) }}</span>
                    <div class="flex flex-1 min-w-0 gap-[12px] overflow-x-auto [scrollbar-width:thin]">
                        <span v-for="medium in usedMedia" :key="medium.id" class="inline-flex items-center gap-[5px] whitespace-nowrap">
                            <span class="inline-block w-[16px] h-[3px]" :style="{ background: medium.color }" />{{ medium.name }}
                        </span>
                    </div>
                    <span class="font-code text-[11px] whitespace-nowrap" :title="t('industrialSite')">{{ scene.site.width }} × {{ scene.site.depth }} m</span>
                    <el-tooltip :content="t('hint')" placement="top-end">
                        <el-button text circle size="small" :icon="QuestionFilled" :aria-label="t('hint')" />
                    </el-tooltip>
                </footer>
            </main>
            <aside v-if="(selected || pipeline) && inspectorOpen" class="properties flex flex-col shrink-0 box-border w-[238px] max-w-full gap-[10px] p-[13px] pt-0 border-l border-l-solid border-line bg-surface overflow-y-auto [scrollbar-width:thin] text-[12px] text-body [&>*]:shrink-0 [&>label]:flex [&>label]:flex-col [&>label]:gap-[4px]"
                :class="{ 'absolute right-0 inset-y-0 z-5 shadow-dark': compact }">
                <div class="flex items-center gap-[7px] min-h-[43px] border-b border-b-solid border-line">
                    <el-icon class="text-primary" :size="15"><Operation /></el-icon>
                    <strong class="min-w-0 truncate text-strong text-[13px]" :title="selectedId">{{ selected ? t(equipmentPreset(selected.type).labelKey) : t('industrialPipelines') }} · {{ selectedId }}</strong>
                    <el-button size="small" text circle class="ml-auto!" :icon="Close" :aria-label="t('industrialClose')" @click="inspectorOpen = false" />
                </div>
                <template v-if="selected">
                    <span v-if="selected.symbol" class="text-muted text-[11px] break-all">{{ selected.symbol.code }} · v{{ selected.symbol.revision }}</span>
                    <el-switch v-if="selected.symbol?.visual.kind === 'sfc' && selected.symbol.visual.shapes.some(shape => shape.spin)"
                        :model-value="selected.symbol.visual.running" :active-text="t('running')" :disabled="generating"
                        @change="updateSelected('symbol', { ...selected.symbol, visual: { ...selected.symbol.visual, running: $event } })" />
                    <label>{{ t('label') }}<el-input v-model="draft.label" size="small" :disabled="generating"
                            @change="updateSelected('label', $event)" /></label>
                    <label>{{ t('tag') }}<el-input v-model="draft.tag" size="small" :disabled="generating"
                            @change="updateSelected('tag', $event)" /></label>
                    <label v-if="selected.symbol?.visual.kind !== 'glb'" class="flex-row! items-center">{{ t('color') }}<span class="ml-auto font-code">{{ selected.color }}</span>
                        <input type="color" class="w-[36px] h-[24px] cursor-pointer border-0 bg-transparent" :value="selected.color" :disabled="generating"
                            @change="updateSelected('color', ($event.target as HTMLInputElement).value)" />
                    </label>
                    <fieldset v-for="field in (['position', 'size'] as const)" :key="field" class="grid gap-[5px] border-0 m-0 p-0 min-w-0">
                        <legend class="mb-[5px] text-strong font-semibold">{{ t(field) }}</legend>
                        <label v-for="(axis, index) in (field === 'position' ? ['X', 'Y', 'Z'] : [t('industrialWidth'), t('industrialHeight'), t('industrialDepth')])"
                            :key="axis" class="flex items-center justify-between">{{ axis }}
                            <el-input-number :model-value="selected[field][index]" :min="field === 'size' ? 0.05 : -1000" :max="field === 'size' ? 200 : 1000"
                                :step="field === 'size' ? 0.2 : 0.5" size="small" :disabled="generating" @change="updateSelected(field, $event, index)" />
                        </label>
                    </fieldset>
                    <label class="flex-row! items-center justify-between">{{ t('rotation') }}<el-input-number :model-value="selected.rotation" :min="-360" :max="360"
                            :step="5" size="small" :disabled="generating"
                            @change="updateSelected('rotation', $event)" /></label>
                    <strong class="text-strong">{{ t('industrialPorts') }}</strong>
                    <div class="port-list flex flex-col gap-[4px] max-h-[160px] overflow-auto">
                        <button v-for="port in selected.ports" :key="port.id" type="button" class="port-item flex items-center flex-wrap gap-[4px] text-[12px] text-body px-[6px] py-[5px] rounded-[4px] border border-solid border-line text-left break-all enabled:cursor-pointer enabled:hover:border-primary"
                            :class="connectFrom?.equipment === selected.id && connectFrom.port === port.id ? 'active bg-primary-light-9 border-primary!' : 'bg-fill'"
                            :disabled="!connectMode" :title="connectMode ? t('industrialPortHint') : t('industrialConnectHint')"
                            @click="pickPort(selected.id, port.id)">
                            <span>{{ port.id }}</span><small class="ml-auto text-[11px]">{{ port.medium }} · {{ port.direction }} · Ø{{ port.diameter
                                }}</small>
                        </button>
                        <small v-if="!selected.ports.length">{{ t('industrialNoPorts') }}</small>
                    </div>
                    <div class="properties-actions flex flex-wrap gap-[6px] [&>button]:ml-0!">
                        <el-button :icon="CopyDocument" size="small" :disabled="generating" @click="duplicateSelected">{{ t('industrialDuplicate')
                            }}</el-button>
                        <el-button :icon="Delete" type="danger" plain size="small" :disabled="generating" @click="removeSelected">{{
                            t('remove') }}</el-button>
                    </div>
                </template>
                <template v-else-if="pipeline">
                    <label>{{ t('industrialMedium') }}<el-input :model-value="pipeline.medium" disabled /></label>
                    <label>{{ t('industrialDiameter') }}<el-input :model-value="String(pipeline.diameter)"
                            disabled /></label>
                    <small class="font-code text-[11px] break-all">{{ pipeline.from.equipment }}.{{ pipeline.from.port }} → {{ pipeline.to.equipment }}.{{
                        pipeline.to.port }}</small>
                    <el-button :icon="Delete" type="danger" plain size="small" :disabled="generating" @click="removeSelected">{{
                        t('remove') }}</el-button>
                </template>
            </aside>
        </div>
        <input ref="fileInput" hidden type="file" accept=".json,application/json" @change="openScene" />
    </section>
</template>
