<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import type { ScadaResource } from '@scada-host/workspace/desktop.ts'
import { validateBinding, type DrawingBinding, type DrawingNode, type DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import { fetchDataBindings, type DataSource } from '@scada-kernel/project-assets/data-binding.mjs'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElButton, ElCheckbox, ElDialog, ElOption, ElSelect } from 'element-plus'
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
}
function close() {
    revision++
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
onBeforeUnmount(() => { revision++ })
</script>

<template>
    <ElButton data-testid="open-data-binding" :disabled="!editing" @click="open">{{ t('scada.dataBinding')
    }}</ElButton>
    <!-- 用 el-dialog 而不是原生 <dialog>.showModal()：弹窗与里面的选择框、勾选框、按钮
         必须和属性面板同一套控件。原生 dialog 还会自带一层浏览器绘制的 backdrop，
         深色工作台里它与组件库的遮罩叠成两层灰。 -->
    <ElDialog v-model="opened" class="drawing-binding-dialog" data-testid="data-binding-dialog"
        :title="t('scada.dataBinding') + ' · ' + ('label' in node ? node.label : node.text)" width="min(760px, 92vw)"
        append-to-body destroy-on-close @closed="revision++">
        <div class="binding-body">
            <label class="binding-field">{{ t('scada.bindingSource') }}
                <ElSelect :model-value="mode" data-testid="binding-source" popper-class="scada-select-popper"
                    @change="(value: string) => { mode = value; switchMode() }">
                    <ElOption value="resource" :label="t('scada.bindingResource')" />
                    <ElOption value="latest" :label="t('scada.bindingLatest')" />
                    <ElOption v-if="deviceBinding !== false" value="history" :label="t('scada.bindingHistory')" />
                </ElSelect>
            </label>
            <ResourceBindingEditor v-if="mode === 'resource'" :source="source" @change="changeSource" />
            <DrawingPointBinding v-else :key="mode" :node="draftNode" :editing="true"
                :update="(patch) => draft = patch.binding ? { ...defaults(), ...patch.binding } : undefined"
                :variables="mode === 'latest' ? variables : []" :device-binding="deviceBinding"
                :apis="mode === 'latest' ? apis : []" @device="emit('device', $event)" />
            <label v-if="mode === 'history'" class="binding-field">{{ t('scada.bindingWindow') }}
                <ElSelect :model-value="windowMillis" data-testid="binding-window" popper-class="scada-select-popper"
                    @change="(value: number) => (windowMillis = value)">
                    <ElOption :value="3600000" :label="t('scada.bindingHour')" />
                    <ElOption :value="86400000" :label="t('scada.bindingDay')" />
                    <ElOption :value="604800000" :label="t('scada.bindingWeek')" />
                </ElSelect>
                <small>{{ t('scada.bindingHistoryLimit') }}</small>
            </label>
            <ElCheckbox v-if="draft" :model-value="draft.openOnClick !== false"
                @change="(value: string | number | boolean) => draft = { ...defaults(), ...draft, openOnClick: Boolean(value) }">
                {{ t('scada.bindingOpenOnClick') }}
            </ElCheckbox>
            <p v-if="error" role="alert">{{ error }}</p>
            <pre v-if="preview" data-testid="binding-preview">{{ preview }}</pre>
        </div>
        <template #footer>
            <ElButton v-if="mode !== 'latest'" :disabled="probing" data-testid="binding-probe" @click="probe">
                {{ t('scada.bindingProbe') }}
            </ElButton>
            <ElButton @click="props.update({ binding: undefined }); close()">{{ t('scada.bindingClear')
            }}</ElButton>
            <ElButton @click="close">{{ t('scada.bundleCancel') }}</ElButton>
            <ElButton type="primary" data-testid="binding-apply" @click="apply">{{ t('scada.bindingApply') }}</ElButton>
        </template>
    </ElDialog>
</template>

<style>
/* 弹窗控件全是 el-*：这里只做两件事 —— 把 `--el-*` 令牌指到组态皮肤（弹窗 teleport 到 body，
 * 拿不到工作台根节点上的映射，深色下会掉出一块白底），以及说明文字与代码块的排版。
 * 不再给 input/select/button 写皮肤：`.drawing-binding-dialog input` 这类「类 + 类型」
 * 选择器优先级高于 `.el-input__inner` / `.el-button`，会把组件库外观整片盖回原生控件。 */
.drawing-binding-dialog {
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

.drawing-binding-dialog .el-dialog__header {
    margin: 0;
    padding: 14px 18px;
    border-bottom: 1px solid #315672;
}

.drawing-binding-dialog .el-dialog__body {
    padding: 0;
}

.drawing-binding-dialog .el-dialog__footer {
    padding: 14px 18px;
    border-top: 1px solid #315672;
}

.drawing-binding-dialog .binding-body {
    display: grid;
    gap: 14px;
    padding: 18px;
    overflow: auto;
    max-height: calc(100vh - 210px);
}

/* 字段是「标签在上、控件在下」的竖排：el-select / el-input 都是块级宽度，靠 label 自带的
 * grid 排，不重写控件自身的盒模型。 */
.drawing-binding-dialog label,
.drawing-binding-dialog .resource-binding,
.drawing-binding-dialog .point-binding {
    display: grid;
    gap: 8px;
}

.drawing-binding-dialog small {
    color: #9fb4c7;
    font-size: 11px;
    line-height: 1.6;
}

.drawing-binding-dialog pre {
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
}

.drawing-binding-dialog [role='alert'] {
    margin: 0;
    color: #fbbf24;
    font-size: 12px;
}
</style>
