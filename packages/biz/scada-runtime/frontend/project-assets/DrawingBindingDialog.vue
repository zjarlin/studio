<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import type { ScadaResource } from '@scada-host/workspace/desktop.ts'
import { validateBinding, type DrawingBinding, type DrawingNode, type DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import { fetchDataBindings, type DataSource } from '@scada-kernel/project-assets/data-binding.mjs'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ScadaRuntimeService } from '../../shared/index.ts'
import DrawingPointBinding from './DrawingPointBinding.vue'
import ResourceBindingEditor from './ResourceBindingEditor.vue'

const props = withDefaults(defineProps<{
    node: DrawingNode | DrawingShape; editing: boolean; update: (patch: { binding?: DrawingBinding }) => void
    variables: ScadaResource[]; deviceBinding?: boolean; apis?: { code: string; name: string; logic?: string }[]
}>(), { deviceBinding: true })
const emit = defineEmits<{ device: [id: string] }>()
const { t } = useI18n()
const runtimeService = useService(ScadaRuntimeService)
const dialog = ref<HTMLDialogElement>()
const opened = ref(false)
const draft = ref<DrawingBinding>()
const source = ref<DataSource>()
const mode = ref('latest')
const windowMillis = ref(3600000)
const error = ref('')
const preview = ref('')
const probing = ref(false)
let revision = 0
watch([draft, source, windowMillis], () => { revision++; probing.value = false; preview.value = ''; error.value = '' }, { deep: true, flush: 'sync' })
const draftNode = computed(() => ({ ...props.node, binding: draft.value }))
const defaults = () => ({ unit: '', decimals: 2, maxAgeMillis: 30000, runningValue: '1', alarmValue: '', openOnClick: true })
async function open() {
    revision++
    error.value = ''
    preview.value = ''
    probing.value = false
    const binding = props.node.binding ? JSON.parse(JSON.stringify(props.node.binding)) : undefined
    source.value = binding?.source
    mode.value = source.value?.kind ?? 'latest'
    windowMillis.value = source.value?.kind === 'history' ? source.value.windowMillis : 3600000
    draft.value = source.value?.kind === 'history'
        ? { ...defaults(), ...binding, source: undefined, deviceId: source.value.deviceId, key: source.value.key }
        : binding
    opened.value = true
    await nextTick()
    dialog.value?.showModal()
}
function close() {
    revision++
    dialog.value?.close()
    opened.value = false
}
function switchMode() {
    revision++
    probing.value = false
    error.value = ''
    preview.value = ''
    source.value = undefined
    draft.value = undefined
}
function changeSource(value: DataSource) {
    source.value = value
    draft.value = { ...defaults(), ...draft.value, source: value }
}
function binding() {
    const current = draft.value
    if (mode.value === 'resource') {
        return validateBinding({ ...defaults(), ...current, source: source.value, deviceId: undefined, key: undefined, api: undefined, variableId: undefined })
    }
    if (mode.value === 'history') {
        return validateBinding({
            ...defaults(), ...current, deviceId: undefined, key: undefined, api: undefined, variableId: undefined,
            source: { kind: 'history', deviceId: current?.deviceId, key: current?.key, windowMillis: windowMillis.value, limit: 100 }
        })
    }
    return validateBinding(current)
}
function apply() {
    try {
        const selected = binding()
        if (selected?.source && 'input' in props.node && props.node.input) { error.value = t('scada.bindingReadOnly'); return }
        props.update({ binding: selected })
        close()
    } catch { error.value = t('scada.bindingIncomplete') }
}
async function probe() {
    const current = ++revision
    probing.value = true
    error.value = ''
    preview.value = ''
    try {
        const selected = binding()
        if (!selected?.source) { throw new Error(t('scada.bindingIncomplete')) }
        const result = (await fetchDataBindings({ preview: selected.source }, runtimeService.bindingPorts())).preview
        if (current !== revision) { return }
        if (result?.error) { throw new Error(t('scada.' + result.error) === 'scada.' + result.error ? t('scada.bindingFailure') + ': ' + result.error : t('scada.' + result.error)) }
        preview.value = JSON.stringify(result?.value ?? null, null, 2)
    } catch (cause) {
        if (current === revision) { error.value = String(cause instanceof Error ? cause.message : cause) }
    } finally { if (current === revision) { probing.value = false } }
}
onBeforeUnmount(() => { revision++; dialog.value?.close() })
</script>

<template>
    <button type="button" data-testid="open-data-binding" :disabled="!editing" @click="open">{{ t('scada.dataBinding')
        }}</button>
    <Teleport to="body">
        <dialog v-if="opened" ref="dialog" class="drawing-binding-dialog" data-testid="data-binding-dialog"
            @cancel.prevent="close" @keydown.stop @pointerdown.stop @click.stop>
            <header><strong>{{ t('scada.dataBinding') }} · {{ 'label' in node ? node.label : node.text
                    }}</strong><button type="button" :aria-label="t('scada.close')" @click="close">×</button></header>
            <div class="binding-body">
                <label>{{ t('scada.bindingSource') }}
                    <select v-model="mode" data-testid="binding-source" @change="switchMode">
                        <option value="resource">{{ t('scada.bindingResource') }}</option>
                        <option value="latest">{{ t('scada.bindingLatest') }}</option>
                        <option v-if="deviceBinding !== false" value="history">{{ t('scada.bindingHistory') }}</option>
                    </select>
                </label>
                <ResourceBindingEditor v-if="mode === 'resource'" :source="source" @change="changeSource" />
                <DrawingPointBinding v-else :key="mode" :node="draftNode" :editing="true"
                    :update="(patch) => draft = patch.binding ? { ...defaults(), ...patch.binding } : undefined"
                    :variables="mode === 'latest' ? variables : []" :device-binding="deviceBinding"
                    :apis="mode === 'latest' ? apis : []" @device="emit('device', $event)" />
                <label v-if="mode === 'history'">{{ t('scada.bindingWindow') }}
                    <select v-model="windowMillis" data-testid="binding-window">
                        <option :value="3600000">{{ t('scada.bindingHour') }}</option>
                        <option :value="86400000">{{ t('scada.bindingDay') }}</option>
                        <option :value="604800000">{{ t('scada.bindingWeek') }}</option>
                    </select>
                    <small>{{ t('scada.bindingHistoryLimit') }}</small>
                </label>
                <label v-if="draft" class="binding-checkbox"><input v-model="draft.openOnClick" type="checkbox" />{{
                    t('scada.bindingOpenOnClick') }}</label>
                <button v-if="mode !== 'latest'" type="button" :disabled="probing" data-testid="binding-probe"
                    @click="probe">{{ t('scada.bindingProbe') }}</button>
                <p v-if="error" role="alert">{{ error }}</p>
                <pre v-if="preview" data-testid="binding-preview">{{ preview }}</pre>
            </div>
            <footer>
                <button type="button" @click="props.update({ binding: undefined }); close()">{{ t('scada.bindingClear')
                    }}</button>
                <button type="button" @click="close">{{ t('scada.bundleCancel') }}</button>
                <button type="button" data-testid="binding-apply" @click="apply">{{ t('scada.bindingApply') }}</button>
            </footer>
        </dialog>
    </Teleport>
</template>

<style>
.drawing-binding-dialog {
    box-sizing: border-box;
    width: min(760px, calc(100vw - 32px));
    max-height: calc(100vh - 40px);
    padding: 0;
    border: 1px solid #315672;
    border-radius: 12px;
    color: #dce8f3;
    background: #0f2032;
    color-scheme: dark;
    --el-bg-color: #0f2032;
    --el-bg-color-overlay: #142c42;
    --el-fill-color-blank: #142c42;
    --el-fill-color-light: #1e3c55;
    --el-text-color-primary: #dce8f3;
    --el-text-color-regular: #dce8f3;
    --el-border-color: #315672;
    --el-border-color-light: #315672;
}

.drawing-binding-dialog::backdrop {
    background: rgb(0 8 20 / 65%);
}

.drawing-binding-dialog header,
.drawing-binding-dialog footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid #315672;
}

.drawing-binding-dialog footer {
    justify-content: flex-end;
    border-top: 1px solid #315672;
    border-bottom: 0;
}

.drawing-binding-dialog .binding-body {
    display: grid;
    gap: 14px;
    padding: 18px;
    overflow: auto;
    max-height: calc(100vh - 210px);
}

.drawing-binding-dialog label,
.drawing-binding-dialog .resource-binding {
    display: grid;
    gap: 8px;
}

.drawing-binding-dialog input,
.drawing-binding-dialog select,
.drawing-binding-dialog button {
    padding: 8px;
    color: #dce8f3;
    background: #142c42;
    border: 1px solid #315672;
    border-radius: 5px;
}

.drawing-binding-dialog button {
    cursor: pointer;
}

.drawing-binding-dialog button:disabled {
    opacity: .45;
    cursor: default;
}

.drawing-binding-dialog .binding-checkbox,
.drawing-binding-dialog .binding-pagination {
    display: flex;
    align-items: center;
    gap: 10px;
}

.drawing-binding-dialog pre {
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
}

.drawing-binding-dialog [role=alert] {
    color: #fbbf24;
}
</style>
