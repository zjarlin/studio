<script setup lang="ts">
import { ScadaHostApiService } from '@scada-host/api/scadaApi'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { compositionDependencies, createCompositionSymbol } from '@scada-kernel/graphics/composition/model.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { nodeSymbol } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { ElAlert, ElButton, ElCheckbox, ElCheckboxGroup, ElDialog, ElInput } from 'element-plus'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { compositionMessages } from './messages'
import { COMPOSITION_PREFIX, compositionCodeFromName, isCompositionCode } from './symbol-code.mjs'

const props = defineProps<{
    scene: DrawingScene
    catalog: SymbolDefinition[]
    selectedId: string
}>()
const emit = defineEmits<{ saved: [assets: ScadaResource[]] }>()
const { t } = useI18n({ useScope: 'local', messages: compositionMessages })
const api = useService(ScadaHostApiService)
const visible = ref(false)
const ids = ref<string[]>([])
const removals = ref<string[]>([])
const exposed = ref<string[]>([])
const portNames = ref<Record<string, string>>({})
const name = ref('')
/** 已占用的**项目图元** code：内置图元形状不同，拿它们去重只会无谓加序号。 */
const takenCodes = computed(() =>
    props.catalog.filter((symbol) => symbol.code.startsWith(COMPOSITION_PREFIX)).map((symbol) => symbol.code)
)
// 标识跟着名称实时派生（`custom_` + 拼音），输入框只读：落库后服务端拒改。
const code = computed(() => compositionCodeFromName(name.value, takenCodes.value))
const error = ref('')
const saving = ref(false)
/** 保存阶段：快照构建与服务端写入都是秒级操作，按钮上必须能看见当前在做什么。 */
const stage = ref<'snapshot' | 'upload' | ''>('')
const objects = computed(() => [...props.scene.nodes, ...(props.scene.shapes ?? [])])
const currentIds = computed(() => ids.value.filter((id) => objects.value.some((item) => item.id === id)))
const dependencies = computed(() => visible.value ? compositionDependencies(props.scene, currentIds.value) : [])
const portCandidates = computed(() => props.scene.nodes
    .filter((node) => ids.value.includes(node.id))
    .flatMap((node) => nodeSymbol(node, props.catalog).ports.map((port) => ({
        key: `${node.id}.${port.id}`, node: node.id, port: port.id
    }))))
const portMappings = computed(() => portCandidates.value
    .filter((candidate) => exposed.value.includes(candidate.key))
    .map((candidate) => ({ id: portNames.value[candidate.key] ?? '', node: candidate.node, port: candidate.port })))
const portError = computed(() => {
    const names = portMappings.value.map((mapping) => mapping.id)
    return names.length > 32 || new Set(names).size !== names.length ||
        names.some((id) => !/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(id)) ? t('invalidPorts') : ''
})
function mapped(endpoint?: { node: string; port: string }) {
    return endpoint && portMappings.value.some((mapping) => mapping.node === endpoint.node && mapping.port === endpoint.port)
}
const ready = computed(
    () =>
        ids.value.length > 0 &&
        currentIds.value.length === ids.value.length &&
        !portError.value &&
        dependencies.value.every(
            (item) => item.kind !== 'unsupported' && (removals.value.includes(item.path) || mapped(item.endpoint))
        )
)
watch(ids, () => {
    removals.value = []
    exposed.value = []
})
watch(portCandidates, (candidates) => {
    portNames.value = Object.fromEntries(candidates.map((candidate, index) => [
        candidate.key, portNames.value[candidate.key] ?? `port_${index + 1}`
    ]))
}, { immediate: true })
function open(all: boolean) {
    ids.value = all
        ? objects.value.map((item) => item.id)
        : props.selectedId
            ? [props.selectedId]
            : []
    removals.value = []
    exposed.value = []
    error.value = ''
    visible.value = true
}
/**
 * 让浏览器先把「保存中」画出来再干重活。
 * `createCompositionSymbol` 是同步的（要克隆子图元定义，复合图元可达数 MB），
 * 不先让出主线程，按钮的 loading 态要等到整段同步工作结束后才第一次绘制，
 * 表现就是「点了没反应」。
 */
function paint() {
    return new Promise<void>((resolve) => {
        const frame: (callback: () => void) => void =
            typeof requestAnimationFrame === 'function'
                ? (callback) => requestAnimationFrame(() => callback())
                : (callback) => setTimeout(callback, 0)
        // 双帧：第一帧把 DOM 更新排进去，第二帧在绘制之后回调，保证 loading 真的上屏。
        frame(() => frame(() => resolve()))
    })
}
async function save() {
    if (saving.value || !ready.value) return
    // 派生不出标识只会是「名称里没有字母/数字」，与「名称为空」同一句提示。
    if (!isCompositionCode(code.value) || !name.value.trim()) {
        error.value = t('invalid')
        return
    }
    saving.value = true
    stage.value = 'snapshot'
    error.value = ''
    try {
        await nextTick()
        await paint()
        const definition = createCompositionSymbol(props.scene, props.catalog, {
            code: code.value,
            name: name.value.trim(),
            ids: ids.value,
            removeDependencies: removals.value,
            portMappings: portMappings.value
        })
        const { code: symbolCode, name: symbolName, assetVersion: _version, ...content } = definition
        stage.value = 'upload'
        await paint()
        const assets = await api.saveGlobalSymbol({
            expectedRevision: '0',
            code: symbolCode,
            name: symbolName ?? name.value.trim(),
            kind: 'SYMBOL',
            content
        })
        if (!assets.some((asset) => asset.kind === 'SYMBOL' && asset.code === symbolCode)) {
            throw new Error(t('missing'))
        }
        emit('saved', assets)
        visible.value = false
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        saving.value = false
        stage.value = ''
    }
}
defineExpose({ open })
</script>

<template>
    <ElDialog v-model="visible" :title="t('title')" width="min(680px, 94vw)" :close-on-click-modal="!saving"
        :close-on-press-escape="!saving" :show-close="!saving">
        <ElAlert :title="t('limitation')" type="info" :closable="false" />
        <fieldset :disabled="saving" class="composition-form">
            <label>{{ t('code') }}
                <ElInput :model-value="code" readonly :placeholder="t('codeHint')" :aria-label="t('code')" />
                <!-- 名称一填就有值，placeholder 永远看不到：说明必须常显，否则用户只看到一个
                     填了值、改不动、又没人解释原因的输入框。 -->
                <small class="composition-hint">{{ t('codeHint') }}</small>
            </label>
            <label>{{ t('name') }}
                <ElInput v-model="name" :disabled="saving" />
            </label>
            <strong>{{ t('objects') }}</strong>
            <ElCheckboxGroup v-model="ids" :disabled="saving" class="composition-list">
                <ElCheckbox v-for="item in objects" :key="item.id" :value="item.id">{{ ('label' in item ? item.label :
                    item.kind) || item.id }} · {{ item.id }}</ElCheckbox>
            </ElCheckboxGroup>
            <ElAlert v-if="!ids.length" :title="t('empty')" type="warning" :closable="false" />
            <template v-if="portCandidates.length">
                <strong>{{ t('ports') }}</strong>
                <p>{{ t('portsHelp') }}</p>
                <ElCheckboxGroup v-model="exposed" :disabled="saving" class="composition-list">
                    <div v-for="candidate in portCandidates" :key="candidate.key" class="composition-port">
                        <ElCheckbox :value="candidate.key">{{ t('expose') }}: {{ candidate.key }}</ElCheckbox>
                        <ElInput v-model="portNames[candidate.key]" :aria-label="`${t('publicId')}: ${candidate.key}`"
                            :disabled="saving || !exposed.includes(candidate.key)" />
                    </div>
                </ElCheckboxGroup>
                <ElAlert v-if="portError" :title="portError" type="error" :closable="false" />
            </template>
            <template v-if="dependencies.length">
                <p>{{ t('dependencies') }}</p>
                <ElCheckboxGroup v-model="removals" :disabled="saving" class="composition-list">
                    <ElCheckbox v-for="item in dependencies" :key="item.path" :value="item.path"
                        :disabled="item.kind === 'unsupported' || !!mapped(item.endpoint)">
                        {{ item.kind === 'unsupported' ? t('unsupported') : mapped(item.endpoint) ? t('mapped') :
                            t('remove') }}: {{ item.path }} —
                        {{ t('dependency.' + item.kind) }}
                    </ElCheckbox>
                </ElCheckboxGroup>
            </template>
        </fieldset>
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <template #footer>
            <ElButton :disabled="saving" @click="visible = false">{{ t('cancel') }}</ElButton>
            <ElButton type="primary" :loading="saving" :disabled="!ready" @click="save">{{
                stage ? t('stage.' + stage) : t('save')
            }}</ElButton>
        </template>
    </ElDialog>
</template>

<style scoped>
.composition-form {
    display: grid;
    gap: 12px;
    border: 0;
    padding: 16px 0;
}

.composition-hint {
    display: block;
    margin-top: 4px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.composition-list {
    display: flex;
    flex-direction: column;
    max-height: 240px;
    overflow: auto;
}

.composition-list :deep(.el-checkbox) {
    height: auto;
    min-height: 32px;
    white-space: normal;
}

.composition-list :deep(.el-checkbox__label) {
    white-space: normal;
    overflow-wrap: anywhere;
}

.composition-port {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(100px, 1fr);
    align-items: center;
    gap: 12px;
    margin: 4px 0;
}
</style>
