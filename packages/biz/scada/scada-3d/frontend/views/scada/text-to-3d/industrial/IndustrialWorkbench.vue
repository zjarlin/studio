<script setup lang="ts">
import { canvasIdentity } from '@scada-host/host/identity.ts'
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
import IndustrialViewport from './IndustrialViewport.vue'

const AGENT = 'scadaText3dIndustrial'
const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const storageKey = `scada.text3d.industrial.v1.${canvasIdentity().tenantId || 'default'}.${canvasIdentity().userId || 'anonymous'}`
const scene = ref<IndustrialScene>(emptyIndustrialScene())
const selectedId = ref('')
const selected = computed(() => scene.value.equipment.find((item) => item.id === selectedId.value))
const pipeline = computed(() => scene.value.pipelines.find((item) => item.id === selectedId.value))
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
    try { localStorage.setItem(storageKey, JSON.stringify(scene.value)) }
    catch { error.value = t('storage') }
}

function commit(value: unknown, fit = false) {
    const next = validateIndustrialScene(value, { allowEmpty: true })
    history.value = [...history.value.slice(-19), scene.value]
    scene.value = next
    revision++
    if (!next.equipment.some((item) => item.id === selectedId.value) && !next.pipelines.some((item) => item.id === selectedId.value)) {
        selectedId.value = ''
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
    commands.value = JSON.stringify(previous, null, 2)
    persist()
}

function updateSelected(field: keyof Equipment, value: unknown, axis?: number) {
    if (!selected.value) { return }
    const next = JSON.parse(JSON.stringify(scene.value)) as IndustrialScene
    const item = next.equipment.find((node) => node.id === selectedId.value)!
    if (axis !== undefined) {
        (item[field] as unknown as number[])[axis] = Number(value)
    } else {
        Object.assign(item, { [field]: value })
    }
    try { commit(next) } catch (cause) { showError(cause) }
}

// 删除设备时一并删除引用它的管线，避免留下悬空端口。
function removeSelected() {
    const id = selectedId.value
    try {
        commit({
            ...scene.value,
            equipment: scene.value.equipment.filter((item) => item.id !== id),
            pipelines: scene.value.pipelines.filter((item) => item.from.equipment !== id && item.to.equipment !== id)
        })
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
        const current = settings.value || await getGenerationSettings(AGENT)
        if (controller.signal.aborted) { return }
        if (current.modelCode !== model.value.trim()) {
            await saveGenerationModel(current, model.value.trim(), AGENT)
        }
        settings.value = { ...current, modelCode: model.value.trim() }
        if (controller.signal.aborted) { return }
        const result = await generateScene(prompt.value.trim(), scene.value, controller.signal, { agentCode: AGENT, validate: validateIndustrialScene })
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
    try {
        const saved = localStorage.getItem(storageKey)
        if (saved) { scene.value = parseIndustrialScene(saved, { allowEmpty: true }); nextTick(() => viewport.value?.fit()) }
        commands.value = JSON.stringify(scene.value, null, 2)
    } catch (cause) { showError(cause) }
    try {
        settings.value = await getGenerationSettings(AGENT)
        model.value = settings.value.modelCode
    } catch (cause) { showError(cause) }
    try { models.value = await getProviderModels() }
    catch { models.value = [] }
})
onBeforeUnmount(() => { cancel() })
</script>

<template>
    <section class="industrial-workbench">
        <header class="topbar">
            <div>
                <h3>{{ t('industrialTitle') }}</h3>
                <p>{{ t('industrialSubtitle') }}</p>
            </div>
            <div class="actions">
                <el-button :disabled="generating" @click="commit(exampleIndustrialScene(), true)">{{
                    t('industrialExample') }}</el-button>
                <el-button :disabled="generating" @click="commit(emptyIndustrialScene(), true)">{{ t('clear')
                    }}</el-button>
                <el-button :disabled="generating" @click="fileInput?.click()">{{ t('open') }}</el-button>
                <el-button @click="saveScene">{{ t('save') }}</el-button>
                <el-button type="primary" :disabled="!scene.equipment.length" @click="exportGlb">{{ t('export')
                    }}</el-button>
            </div>
        </header>
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon role="alert" />
        <div class="workspace">
            <aside class="sidebar">
                <label for="industrial-prompt">{{ t('prompt') }}</label>
                <el-input id="industrial-prompt" v-model="prompt" type="textarea" :rows="5" :maxlength="4000"
                    :placeholder="t('industrialPlaceholder')" :disabled="generating" />
                <label for="industrial-model">{{ t('model') }}</label>
                <el-select id="industrial-model" v-model="model" filterable allow-create default-first-option
                    :disabled="generating" :aria-label="t('model')">
                    <el-option v-for="item in models" :key="item.id" :label="item.id" :value="item.id" />
                </el-select>
                <small>{{ t('industrialModelHint') }}</small>
                <el-alert v-if="modelUnavailable" type="warning" :closable="false" show-icon role="alert"
                    :title="t('modelUnavailable', { model: model.trim() })" />
                <el-button v-if="!generating" type="primary" :disabled="!prompt.trim() || modelUnavailable" @click="generate">{{
                    t('generate') }}</el-button>
                <el-button v-else @click="cancel">{{ t('cancel') }}</el-button>
                <p v-if="generating" role="status">{{ t('generating') }}</p>
                <div class="object-heading"><strong>{{ t('industrialEquipment') }}</strong><span>{{ t('industrialCount',
                    { equipment: scene.equipment.length, pipelines: scene.pipelines.length }) }}</span></div>
                <div class="object-list">
                    <button v-for="item in scene.equipment" :key="item.id" :class="{ selected: selectedId === item.id }"
                        @click="selectedId = item.id">
                        <span class="swatch" :style="{ background: item.color }" />{{ item.label || item.id }}<small>{{
                            item.type }}</small>
                    </button>
                </div>
                <div class="object-heading"><strong>{{ t('industrialPipelines') }}</strong></div>
                <div class="object-list pipes">
                    <button v-for="item in scene.pipelines" :key="item.id" :class="{ selected: selectedId === item.id }"
                        @click="selectedId = item.id">
                        <span class="swatch"
                            :style="{ background: scene.media.find((media) => media.id === item.medium)?.color || '#7fb2d0' }" />{{
                                item.label || item.id }}<small>{{ item.medium }}</small>
                    </button>
                </div>
                <small>{{ t('industrialBoundary') }}</small>
            </aside>
            <main class="stage">
                <div class="stage-toolbar">
                    <el-button size="small" @click="viewport?.fit()">{{ t('fit') }}</el-button>
                    <el-button size="small" :disabled="!history.length || generating" @click="undo">{{ t('undo')
                        }}</el-button>
                    <el-button size="small" @click="commandsOpen = !commandsOpen">{{ t(commandsOpen ? 'hide' :
                        'commands') }}</el-button>
                    <span>{{ t('hint') }}</span>
                </div>
                <div class="canvas-area">
                    <IndustrialViewport ref="viewport" :document="scene" :selected-id="selectedId" :label="t('preview')"
                        @select="selectedId = $event" @error="error = $event" />
                    <div v-if="!scene.equipment.length" class="empty-hint">{{ t('empty') }}</div>
                </div>
                <div v-if="commandsOpen" class="commands-panel">
                    <el-input v-model="commands" :aria-label="t('commands')" type="textarea" :rows="12"
                        :disabled="generating" />
                    <el-button :disabled="generating" @click="applyCommands">{{ t('apply') }}</el-button>
                </div>
                <small class="footer">{{ t('local') }}</small>
            </main>
            <aside v-if="selected || pipeline" class="properties">
                <template v-if="selected">
                    <strong>{{ selected.id }} · {{ selected.type }}</strong>
                    <label>{{ t('label') }}<el-input v-model="draft.label" :disabled="generating"
                            @change="updateSelected('label', $event)" /></label>
                    <label>{{ t('tag') }}<el-input v-model="draft.tag" :disabled="generating"
                            @change="updateSelected('tag', $event)" /></label>
                    <label>{{ t('color') }}<input type="color" :value="selected.color" :disabled="generating"
                            @change="updateSelected('color', ($event.target as HTMLInputElement).value)" /></label>
                    <fieldset>
                        <legend>{{ t('position') }}</legend>
                        <label v-for="(axis, index) in ['X', 'Y', 'Z']" :key="axis">{{ axis }}<el-input-number
                                :model-value="selected.position[index]" :min="-1000" :max="1000" :step="0.5"
                                size="small" :disabled="generating"
                                @change="updateSelected('position', $event, index)" /></label>
                    </fieldset>
                    <fieldset>
                        <legend>{{ t('size') }}</legend>
                        <label v-for="(axis, index) in ['宽', '高', '深']" :key="axis">{{ axis }}<el-input-number
                                :model-value="selected.size[index]" :min="0.05" :max="200" :step="0.2" size="small"
                                :disabled="generating" @change="updateSelected('size', $event, index)" /></label>
                    </fieldset>
                    <label>{{ t('rotation') }}<el-input-number :model-value="selected.rotation" :min="-360" :max="360"
                            :step="5" size="small" :disabled="generating"
                            @change="updateSelected('rotation', $event)" /></label>
                    <div class="port-list">
                        <small v-for="port in selected.ports" :key="port.id">{{ port.id }} · {{ port.medium }} · {{
                            port.direction }} · Ø{{ port.diameter }}</small>
                    </div>
                    <el-button type="danger" plain :disabled="generating" @click="removeSelected">{{ t('remove')
                        }}</el-button>
                </template>
                <template v-else-if="pipeline">
                    <strong>{{ pipeline.id }}</strong>
                    <label>{{ t('industrialMedium') }}<el-input :model-value="pipeline.medium" disabled /></label>
                    <label>{{ t('industrialDiameter') }}<el-input :model-value="String(pipeline.diameter)"
                            disabled /></label>
                    <small>{{ pipeline.from.equipment }}.{{ pipeline.from.port }} → {{ pipeline.to.equipment }}.{{
                        pipeline.to.port }}</small>
                </template>
            </aside>
        </div>
        <input ref="fileInput" hidden type="file" accept=".json,application/json" @change="openScene" />
    </section>
</template>

<style scoped>
.industrial-workbench {
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--el-text-color-primary);
}

.topbar,
.actions,
.object-heading,
.stage-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
}

.topbar {
    justify-content: space-between;
    flex-wrap: wrap;
}

.topbar h3 {
    margin: 0;
    font-size: 17px;
}

.topbar p,
small {
    color: var(--el-text-color-secondary);
}

.topbar p {
    margin: 4px 0 0;
    font-size: 13px;
}

.actions {
    flex-wrap: wrap;
}

.actions :deep(.el-button + .el-button) {
    margin-left: 0;
}

.workspace {
    display: flex;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    overflow: hidden;
    min-height: 640px;
}

.sidebar,
.properties {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    background: var(--el-bg-color);
}

.sidebar {
    width: 280px;
    flex-shrink: 0;
    border-right: 1px solid var(--el-border-color);
}

.object-heading {
    justify-content: space-between;
    margin-top: 10px;
    font-size: 12px;
}

.object-list {
    max-height: 210px;
    overflow: auto;
}

.object-list.pipes {
    max-height: 150px;
}

.object-list button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border: 1px solid transparent;
    border-radius: 4px;
    color: var(--el-text-color-primary);
    background: transparent;
    cursor: pointer;
    text-align: left;
}

.object-list button.selected {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}

.object-list small {
    margin-left: auto;
}

.swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    flex-shrink: 0;
}

.stage {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.stage-toolbar {
    padding: 8px;
    flex-wrap: wrap;
    background: var(--el-bg-color);
}

.stage-toolbar span {
    margin-left: auto;
    font-size: 11px;
    color: var(--el-text-color-secondary);
}

.canvas-area {
    position: relative;
    flex: 1;
    min-height: 480px;
}

.empty-hint {
    position: absolute;
    top: 45%;
    left: 15%;
    right: 15%;
    text-align: center;
    color: #b2c8e3;
    pointer-events: none;
}

.properties {
    width: 230px;
    flex-shrink: 0;
    border-left: 1px solid var(--el-border-color);
}

.properties label {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
}

.properties fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 6px;
}

.properties fieldset label {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
}

.properties legend {
    font-size: 12px;
    margin-bottom: 5px;
}

.properties input[type=color] {
    width: 100%;
}

.port-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 150px;
    overflow: auto;
}

.footer {
    padding: 8px 12px;
}

.commands-panel {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    padding: 12px;
}

.commands-panel :deep(textarea) {
    font-family: monospace;
}

button:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
}

@media (max-width: 1100px) {
    .workspace {
        flex-wrap: wrap;
    }

    .properties {
        width: 100%;
        flex-direction: row;
        flex-wrap: wrap;
        border-top: 1px solid var(--el-border-color);
    }
}

@media (max-width: 700px) {
    .sidebar {
        width: 100%;
        box-sizing: border-box;
    }

    .stage {
        flex-basis: 100%;
    }
}
</style>
