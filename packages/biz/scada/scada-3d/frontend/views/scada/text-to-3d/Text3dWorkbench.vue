<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { canvasIdentity } from '@scada-host/host/identity.ts'
import { EDEN_CLIENT } from '@zjarlin/http/contract'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import SceneViewport from './SceneViewport.vue'
import { text3dMessages } from './messages.ts'
import { emptyScene, exampleScene, parseScene, validateScene, SceneError, MAX_DOCUMENT_BYTES, type SceneDocument, type SceneObject } from './protocol.mjs'
import { generateScene, getGenerationSettings, saveGenerationModel, type GenerationSettings, getProviderSettings, saveProviderSettings, getProviderModels, type ProviderSettings, type ProviderModel } from './generation.ts'
import { modelUnavailableInCatalog } from './model-selection.mjs'

const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const request = useService(EDEN_CLIENT)
const storageKey = `scada.text3d.v1.${canvasIdentity().tenantId || 'default'}.${canvasIdentity().userId || 'anonymous'}`
const scene = ref<SceneDocument>(emptyScene())
const selectedId = ref('')
const selected = computed(() => scene.value.objects.find((node) => node.id === selectedId.value))
// 文本草稿在失焦时提交，避免受控输入被旧值重置，也让一次编辑只占一步撤销。
const propertyDraft = ref({ label: '', tag: '' })
watch(selected, (node) => {
    propertyDraft.value = { label: node?.label || '', tag: node?.tag || '' }
}, { immediate: true })
const prompt = ref('')
const model = ref('')
const provider = ref<ProviderSettings>()
const baseUrl = ref('')
const apiKey = ref('')
const providerBusy = ref(false)
const providerOpen = ref(false)
const models = ref<ProviderModel[]>([])
const providerSaved = ref(false)
const modelUnavailable = computed(() => modelUnavailableInCatalog(model.value, models.value))

async function refreshModels() {
    providerBusy.value = true
    try { models.value = await getProviderModels(request) }
    catch (cause) { models.value = []; showError(cause) }
    finally { providerBusy.value = false }
}

async function saveProvider() {
    providerBusy.value = true
    providerSaved.value = false
    try {
        provider.value = await saveProviderSettings(request, baseUrl.value.trim(), apiKey.value)
        baseUrl.value = provider.value.baseUrl
        apiKey.value = ''
        providerSaved.value = true
        error.value = ''
        models.value = await getProviderModels(request)
    } catch (cause) { models.value = []; showError(cause) }
    finally { providerBusy.value = false }
}

const settings = ref<GenerationSettings>()
const viewport = ref<InstanceType<typeof SceneViewport>>()
const fileInput = ref<HTMLInputElement>()
const commandsOpen = ref(false)
const commands = ref('')
const error = ref('')
const generating = ref(false)
const history = ref<SceneDocument[]>([])
let pending: AbortController | undefined
let revision = 0

function showError(cause: unknown) {
    if (cause instanceof SceneError) {
        const key = ({ label: 'invalidLabel', color: 'invalidColor' } as Record<string, string>)[cause.code] || cause.code
        error.value = `${t(key)}${cause.detail ? ` · ${cause.detail}` : ''}`
    } else {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}

function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(scene.value)) }
    catch { error.value = t('storage') }
}

function commit(value: unknown, fit = false) {
    const next = validateScene(value)
    history.value = [...history.value.slice(-19), scene.value]
    scene.value = next
    revision++
    if (!next.objects.some((node) => node.id === selectedId.value)) { selectedId.value = '' }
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

function updateSelected(field: keyof SceneObject, value: unknown, axis?: number) {
    if (!selected.value) { return }
    const next = JSON.parse(JSON.stringify(scene.value)) as SceneDocument
    const node = next.objects.find((item) => item.id === selectedId.value)!
    if (axis !== undefined) { (node[field] as number[])[axis] = Number(value) }
    else { Object.assign(node, { [field]: value }) }
    try { commit(next) } catch (cause) { showError(cause) }
}

function applyCommands() {
    try { commit(parseScene(commands.value), true) } catch (cause) { showError(cause) }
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
        const currentSettings = settings.value || await getGenerationSettings(request)
        if (controller.signal.aborted) { return }
        if (currentSettings.modelCode !== model.value.trim()) {
            await saveGenerationModel(request, currentSettings, model.value.trim())
        }
        settings.value = { ...currentSettings, modelCode: model.value.trim() }
        if (controller.signal.aborted) { return }
        const result = await generateScene(request, prompt.value.trim(), scene.value, controller.signal)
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
    anchor.download = `${scene.value.name.replace(/[^\p{L}\p{N}_-]/gu, '_') || 'scene'}.${suffix}`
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
    download(new Blob([JSON.stringify(scene.value, null, 2)], { type: 'application/json' }), 'scene3d.json')
}

async function openScene(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) { return }
    try {
        if (file.size > MAX_DOCUMENT_BYTES) { throw new SceneError('limit') }
        commit(parseScene(await file.text()), true)
    } catch (cause) { showError(cause) }
    finally { input.value = '' }
}

onMounted(async () => {
    try {
        const saved = localStorage.getItem(storageKey)
        if (saved) { scene.value = parseScene(saved); nextTick(() => viewport.value?.fit()) }
        commands.value = JSON.stringify(scene.value, null, 2)
    } catch (cause) { showError(cause) }
    try {
        provider.value = await getProviderSettings(request)
        baseUrl.value = provider.value.baseUrl
        if (provider.value.apiKeyConfigured) { await refreshModels() }
        else { providerOpen.value = true }
    } catch (cause) { providerOpen.value = true; showError(cause) }
    try {
        settings.value = await getGenerationSettings(request)
        model.value = settings.value.modelCode
    } catch (cause) { showError(cause) }
})
onBeforeUnmount(() => { cancel(); apiKey.value = '' })
</script>

<template>
    <section class="text3d-workbench">
        <header class="topbar">
            <div>
                <h2>{{ t('title') }}</h2>
                <p>{{ t('subtitle') }}</p>
            </div>
            <div class="actions">
                <el-button :disabled="generating" @click="commit(exampleScene(), true)">{{ t('examples') }}</el-button>
                <el-button :disabled="generating" @click="commit(emptyScene(), true)">{{ t('clear') }}</el-button>
                <el-button :disabled="generating" @click="fileInput?.click()">{{ t('open') }}</el-button>
                <el-button @click="saveScene">{{ t('save') }}</el-button>
                <el-button type="primary" :disabled="!scene.objects.length" @click="exportGlb">{{ t('export')
                    }}</el-button>
            </div>
        </header>
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon role="alert" />
        <div class="workspace">
            <aside class="sidebar">
                <label for="text3d-prompt">{{ t('prompt') }}</label>
                <el-input id="text3d-prompt" v-model="prompt" type="textarea" :rows="5" :maxlength="4000"
                    :placeholder="t('placeholder')" :disabled="generating" />
                <label for="text3d-model">{{ t('model') }}</label>
                <el-select id="text3d-model" v-model="model" filterable allow-create default-first-option
                    :disabled="generating || providerBusy" :aria-label="t('model')">
                    <el-option v-for="item in models" :key="item.id" :label="item.id" :value="item.id" />
                </el-select>
                <el-button size="small" :loading="providerBusy" :disabled="generating || providerBusy"
                    @click="refreshModels">{{ t('refreshModels') }}</el-button>
                <small>{{ t('modelHint') }}</small>
                <el-alert v-if="modelUnavailable" type="warning" :closable="false" show-icon role="alert"
                    :title="t('modelUnavailable', { model: model.trim() })" />
                <el-button size="small" :disabled="generating || providerBusy" @click="providerOpen = !providerOpen">{{
                    t('providerSettings') }}</el-button>
                <div v-if="providerOpen" class="provider-settings">
                    <small>{{ t('sharedProvider') }}</small>
                    <label for="text3d-base-url">Base URL</label>
                    <el-input id="text3d-base-url" v-model="baseUrl" :disabled="generating || providerBusy"
                        placeholder="https://api.openai.com/v1" />
                    <label for="text3d-api-key">API Key</label>
                    <el-input id="text3d-api-key" v-model="apiKey" type="password" show-password
                        autocomplete="new-password" :disabled="generating || providerBusy"
                        :placeholder="t(provider?.apiKeyConfigured ? 'keyKeep' : 'keyRequired')" />
                    <small v-if="provider?.apiKeyConfigured">{{ t('keyConfigured') }} {{ provider.apiKeyMasked
                        }}</small>
                    <el-button :loading="providerBusy"
                        :disabled="generating || providerBusy || !baseUrl.trim() || (!provider?.apiKeyConfigured && !apiKey.trim())"
                        @click="saveProvider">{{ t('saveProvider') }}</el-button>
                    <small v-if="providerSaved" role="status">{{ t('providerSaved') }}</small>
                </div>
                <el-button v-if="!generating" type="primary" :disabled="!prompt.trim() || modelUnavailable"
                    @click="generate">{{ t('generate') }}</el-button>
                <el-button v-else @click="cancel">{{ t('cancel') }}</el-button>
                <p v-if="generating" role="status">{{ t('generating') }}</p>
                <div class="object-heading"><strong>{{ t('objects') }}</strong><span>{{ t('count', {
                    count:
                        scene.objects.length }) }}</span></div>
                <div class="object-list">
                    <button v-for="node in scene.objects" :key="node.id" :class="{ selected: selectedId === node.id }"
                        @click="selectedId = node.id">
                        <span class="swatch" :style="{ background: node.color }" />{{ node.label || node.id }}<small>{{
                            node.kind }}</small>
                    </button>
                </div>
                <small>{{ t('boundary') }}</small>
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
                    <SceneViewport ref="viewport" :document="scene" :selected-id="selectedId" :label="t('preview')"
                        @select="selectedId = $event" @error="error = $event" />
                    <div v-if="!scene.objects.length" class="empty-hint">{{ t('empty') }}</div>
                </div>
                <div v-if="commandsOpen" class="commands-panel">
                    <el-input v-model="commands" :aria-label="t('commands')" type="textarea" :rows="9"
                        :disabled="generating" />
                    <el-button :disabled="generating" @click="applyCommands">{{ t('apply') }}</el-button>
                </div>
                <small class="footer">{{ t('local') }}</small>
            </main>
            <aside v-if="selected" class="properties">
                <strong>{{ selected.id }}</strong>
                <label>{{ t('label') }}<el-input v-model="propertyDraft.label" :disabled="generating"
                        @change="updateSelected('label', $event)" /></label>
                <label>{{ t('tag') }}<el-input v-model="propertyDraft.tag" :disabled="generating"
                        @change="updateSelected('tag', $event)" /></label>
                <label>{{ t('color') }}<input type="color" :value="selected.color" :disabled="generating"
                        @change="updateSelected('color', ($event.target as HTMLInputElement).value)" /></label>
                <fieldset v-for="field in (['position', 'size', 'rotation'] as const)" :key="field"
                    :disabled="generating">
                    <legend>{{ t(field) }}</legend>
                    <label v-for="(axis, index) in ['X', 'Y', 'Z']" :key="axis">{{ axis }}<el-input-number
                            :model-value="selected[field][index]" :min="field === 'size' ? 0.01 : -1000"
                            :max="field === 'size' ? 100 : 1000" :step="field === 'rotation' ? 5 : 0.1" size="small"
                            :disabled="generating" @change="updateSelected(field, $event, index)" /></label>
                </fieldset>
                <el-button type="danger" plain :disabled="generating"
                    @click="commit({ ...scene, objects: scene.objects.filter((node) => node.id !== selectedId) })">{{
                    t('remove') }}</el-button>
            </aside>
        </div>
        <input ref="fileInput" hidden type="file" accept=".json,application/json" @change="openScene" />
    </section>
</template>

<style scoped>
.text3d-workbench {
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

.topbar h2 {
    margin: 0;
    font-size: 20px;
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
    min-height: 620px;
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
    width: 270px;
    flex-shrink: 0;
    border-right: 1px solid var(--el-border-color);
}

.provider-settings {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.object-heading {
    justify-content: space-between;
    margin-top: 10px;
    font-size: 12px;
}

.object-list {
    max-height: 230px;
    overflow: auto;
}

.object-list button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px;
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
    min-height: 440px;
}

.empty-hint {
    position: absolute;
    top: 45%;
    left: 20%;
    right: 20%;
    text-align: center;
    color: #b2c8e3;
    pointer-events: none;
}

.properties {
    width: 200px;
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
