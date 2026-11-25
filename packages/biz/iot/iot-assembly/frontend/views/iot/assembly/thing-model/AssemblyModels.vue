<template>
    <div v-if="config" class="model-page">
        <ModelDocumentEditor v-if="editing" ref="editorRef" :model="editingModel" :initial-key="importKey"
            :initial-document="importDocument" :busy="publishing" :error="error" @publish="publish"
            @cancel="closeEditor" />
        <template v-else>
            <div class="toolbar">
                <div class="selection"><strong>{{ t('iotModels.library') }}</strong><span
                        :title="selected ? t('iotModels.unselectHint') : undefined">{{ t('iotModels.current') }}：{{
                            selected ? `${selected.title} · v${selected.version}` : t('iotModels.none')
                        }}</span>
                </div>
                <div class="actions"><el-button :disabled="!selected" @click="exportModel">{{
                    t('iotModels.export')
                        }}</el-button><el-button :icon="Upload" @click="importInput?.click()">{{
                            t('iotModels.importModel')
                        }}</el-button><el-button type="primary" @click="editModel()">{{
                            t('iotModels.create')
                        }}</el-button></div>
                <input ref="importInput" type="file" accept="application/json,.json,.tm.json" hidden
                    @change="importModelFile" />
            </div>
            <el-alert v-if="error" :title="error" type="error" :closable="false" />
            <ModelLibraryTable v-model:query="query" v-model:show-old="showOld" :models="models" :used-ids="usedIds"
                :selected-id="config.modelId" :loading="loading" @select="selectModel" @edit="editModel"
                @remove="removeModel" />
            <!-- 本体协议：本体自己接什么协议；子设备（三色灯、电表）做成组件，在装配页勾选。 -->
            <CoreProtocolPanel :context="context" />
        </template>
    </div>
</template>
<script setup lang="ts">
import { Upload } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import CoreProtocolPanel from '../authoring/CoreProtocolPanel.vue'
import type { ModelDocument } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ModelDocumentEditor from './ModelDocumentEditor.vue'
import { mergeModels } from './modelLibrary.mjs'
import ModelLibraryTable from './ModelLibraryTable.vue'
import { downloadJsonFile, modelFileName, modelKeyFromFileName } from './modelTransfer.mjs'
import { parseThingModelRows } from './thingModelDocument.ts'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const context = props.context
const config = computed(() => context.configuration.value!)
const selected = computed(() =>
    context.models.value.find((model) => model.id === config.value?.modelId)
)
const usedIds = computed(() =>
    [
        config.value?.modelId,
        ...(config.value?.components.map((component) => component.modelId) || [])
    ].filter((id): id is string => !!id)
)
const models = ref<ModelDocument[]>([])
const query = ref('')
const showOld = ref(false)
const loading = ref(false)
const error = ref('')
const editing = ref(false)
const editingModel = ref<ModelDocument>()
const importKey = ref('')
const importDocument = ref('')
const importInput = ref<HTMLInputElement>()
const publishing = ref(false)
const editorRef = ref<{ beforeLeave: () => Promise<boolean> }>()
let token = 0
let timer: ReturnType<typeof setTimeout> | undefined
async function load() {
    const request = ++token
    loading.value = true
    error.value = ''
    try {
        const found = await context.listModels({
            keyword: query.value.trim() || undefined,
            latestOnly: !showOld.value,
            limit: 1000
        })
        if (request !== token) return
        context.models.value = mergeModels(context.models.value, found)
        // 默认只列最新版本；如果当前装配仍固定旧版，把这一条补回来，避免状态栏有值但列表找不到。
        // 搜索时不强行塞回选中项，保留“真的没有匹配”的空态。
        const active = query.value.trim()
            ? undefined
            : context.models.value.find((model) => model.id === config.value?.modelId)
        models.value = mergeModels(found, active ? [active] : [])
    } catch (cause) {
        if (request === token) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (request === token) loading.value = false
    }
}
watch([query, showOld], () => {
    token++
    clearTimeout(timer)
    timer = setTimeout(load, 200)
})
watch(() => context.view.value?.revision, load, { immediate: true })
onBeforeUnmount(() => {
    token++
    clearTimeout(timer)
})
function editModel(model?: ModelDocument) {
    editingModel.value = model
    importKey.value = ''
    importDocument.value = ''
    error.value = ''
    editing.value = true
}
function closeEditor() {
    editing.value = false
    editingModel.value = undefined
    importKey.value = ''
    importDocument.value = ''
}
/** 导入物模型文件：先读入草稿，用户确认模型标识后再发布，不直接落库。 */
async function importModelFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
        const text = await file.text()
        importKey.value = modelKeyFromFileName(file.name)
        importDocument.value = text
        editingModel.value = undefined
        error.value = ''
        editing.value = true
        try {
            parseThingModelRows(text)
            ElMessage.success(t('iotModels.fileImported'))
        } catch {
            ElMessage.warning(t('iotModels.fileNeedsFix'))
        }
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
        if (importInput.value) importInput.value.value = ''
    }
}
async function selectModel(id: string) {
    if (!config.value) return false
    if (config.value.modelId === id) return true
    const sameKey =
        !!id && selected.value?.key === context.models.value.find((model) => model.id === id)?.key
    const componentPoint = (key: string) =>
        config.value.components.some((component) =>
            key.startsWith(`${component.key}.${component.instanceKey}.`)
        )
    const hasBindings = [
        ...config.value.properties,
        ...config.value.actions,
        ...config.value.events
    ].some((item) => !componentPoint(item.key))
    if (!sameKey && (hasBindings || config.value.enabled)) {
        try {
            await ElMessageBox.confirm(t('iotModels.switchConfirm'), t('iotModels.current'), {
                type: 'warning'
            })
        } catch {
            return false
        }
    }
    if (!sameKey) {
        config.value.properties = config.value.properties.filter((point) => componentPoint(point.key))
        config.value.actions = config.value.actions.filter((action) => componentPoint(action.key))
        config.value.events = config.value.events.filter((event) => componentPoint(event.key))
        // 本体协议指向旧物模型的属性；换模型后必须重新配置。
        config.value.protocol = null
        config.value.connectionId = null
        config.value.enabled = false
    }
    config.value.modelId = id || undefined
    return true
}
async function removeModel(model: ModelDocument) {
    if (usedIds.value.includes(model.id)) {
        ElMessage.warning(t('iotModels.draftUsed'))
        return
    }
    try {
        await ElMessageBox.confirm(
            t('iotModels.removeConfirm', { name: model.title, version: model.version }),
            t('iotModels.remove'),
            { type: 'warning' }
        )
    } catch {
        return
    }
    try {
        await context.removeModel(model.id)
        await load()
        ElMessage.success(t('iotModels.removed'))
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}
async function publish(key: string, document: string) {
    publishing.value = true
    error.value = ''
    try {
        const model = await context.publish(key, document)
        const selected = await selectModel(model.id)
        closeEditor()
        await load()
        ElMessage.success(t(selected ? 'iotModels.published' : 'iotModels.publishedOnly'))
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        publishing.value = false
    }
}
function exportModel() {
    if (!selected.value) return
    const model = selected.value
    downloadJsonFile(modelFileName(model.key, model.version), model.document)
}
defineExpose({
    beforeLeave: () => editorRef.value?.beforeLeave() ?? Promise.resolve(true),
    load,
    validate: () => {
        if (!editing.value) return true
        ElMessage.warning(t('iotModels.saveFirst'))
        return false
    }
})
</script>
<style scoped>
.model-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
    height: 100%;
    min-height: 0;
    overflow-y: auto;
    padding-right: 4px;
}

.toolbar,
.selection,
.actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
}

.toolbar {
    justify-content: space-between;
}

.selection span {
    color: var(--el-text-color-secondary);
}
</style>
