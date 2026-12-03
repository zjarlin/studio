<template>
    <div v-if="config" class="model-page">
        <ModelDocumentEditor v-if="editing" ref="editorRef" :model="editingModel"
            :initial-document="importDocument" :busy="publishing" :error="error" @publish="publish"
            @cancel="closeEditor" />
        <template v-else>
            <!-- 嵌进「组件」页后，本面板不再独占一个页签：标题由外层区块给，
                 这里只保留「当前选中是谁」与操作按钮，避免出现两个同级标题。 -->
            <div class="toolbar">
                <div class="selection"><span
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import CoreProtocolPanel from '../authoring/CoreProtocolPanel.vue'
import type { ModelDocument } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ModelDocumentEditor from './ModelDocumentEditor.vue'
import { sectionsOf } from '../../../../../shared/private-model.ts'
import { mergeModels } from './modelLibrary.mjs'
import ModelLibraryTable from './ModelLibraryTable.vue'
import { downloadJsonFile, modelFileName } from './modelTransfer.mjs'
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
watch(() => context.view.value?.revision, load)
/**
 * 嵌进「组件」页之后，本面板不再由装配工作台的 section 切换触发载入 ——
 * 它和组件勾选表同时在屏上，所以挂载后立刻取一次模型库列表。
 *
 * 两条 watch 的分工：`revision` 那条只负责「保存成功后刷新」，首屏由这里补 ——
 * 装配首屏的 `revision` 是 `undefined` → 首次有值时那条 watch 也会触发一次，
 * 两次并发由 `token` 去重（后到的请求覆盖前一个，不会出现两份结果）。
 */
onMounted(load)
onBeforeUnmount(() => {
    token++
    clearTimeout(timer)
})
function editModel(model?: ModelDocument) {
    editingModel.value = model
    importDocument.value = ''
    error.value = ''
    editing.value = true
}
function closeEditor() {
    editing.value = false
    editingModel.value = undefined
    importDocument.value = ''
}
/**
 * 导入物模型文件：先把内容读成草稿，由文档标题派生模型标识后再发布，不直接落库。
 *
 * 不从文件名取标识：文件名是导出时的键（可能来自另一个宿主），而本平台的标识
 * 是「服务端按标题算出来的那个值」，两者混用会出现同名模型两个键。
 */
async function importModelFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
        const text = await file.text()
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
    // 私有能力不是本体模型的一部分：换物模型只该让「旧物模型那一批」失联，
    // 私有属性/动作/事件的绑定要原样留着（它们的定义还在 `privateModel` 里）。
    const privateKeys = new Set(
        (['properties', 'actions', 'events'] as const).flatMap((section) =>
            Object.keys(sectionsOf(config.value?.privateModel)[section])
        )
    )
    const corePoint = (key: string) => !componentPoint(key) && !privateKeys.has(key)
    const hasBindings = [
        ...config.value.properties,
        ...config.value.actions,
        ...config.value.events
    ].some((item) => corePoint(item.key))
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
        // 保留组件点位与私有能力的绑定，只清「旧本体模型」的那一批。
        config.value.properties = config.value.properties.filter((point) => !corePoint(point.key))
        config.value.actions = config.value.actions.filter((action) => !corePoint(action.key))
        config.value.events = config.value.events.filter((event) => !corePoint(event.key))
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
