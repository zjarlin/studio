<!--
  组件创建向导：组件 = 一种协议 + 一个物模型。
  新建组件时默认在该向导里新建/导入物模型；也可切换为复用模型库里的已有版本。
  键与标题由服务端派生，用户只需选协议、准备物模型、填模板点位。
-->
<template>
    <el-dialog :model-value="true" :title="t('iotSetup.newComponent')" width="min(900px, 96vw)" append-to-body
        :close-on-click-modal="false" @close="emit('cancel')">
        <el-steps :active="step" simple class="steps">
            <el-step :title="t('iotSetup.protocol')" />
            <el-step :title="t('iotSetup.model')" />
            <el-step :title="t('iotSetup.mapping')" />
        </el-steps>
        <el-alert v-if="error" :title="error" type="error" :closable="false" class="error" />
        <!-- 第一步就把「单组件不可多协议」说清：这个约束决定了后面的建模方式
             （一台讲两种协议的设备要拆成两个组件），放到报错里才知道就晚了。 -->
        <el-alert v-if="step === 0" :title="t('iotSetup.singleProtocolNotice')" type="info" :closable="false"
            class="notice" />
        <ProtocolSelect v-if="step === 0" :drivers="drivers" :model-value="protocol?.driverId"
            @update:model-value="selectProtocol" />
        <template v-else-if="step === 1">
            <el-segmented v-model="mode" :options="modes" class="model-mode" />
            <template v-if="mode === 'existing'">
                <el-form label-position="top">
                    <el-form-item :label="t('iotSetup.model')">
                        <div class="model-picker">
                            <el-select :model-value="modelId" filterable remote
                                :remote-method="(query) => emit('search', query)"
                                :placeholder="t('iotSetup.modelPlaceholder')" @update:model-value="selectModel">
                                <el-option v-for="item in options" :key="item.id" :value="item.id"
                                    :label="modelLabel(item)">
                                    <span>{{ item.title }} · v{{ item.version }}</span>
                                    <el-tag v-if="isOutdated(item, latest)" size="small" type="info" class="old-tag">{{
                                        t('iotModels.old')
                                        }}</el-tag>
                                </el-option>
                            </el-select>
                            <el-button :icon="Download" :disabled="!selectedModel" @click="exportModel">{{
                                t('iotSetup.modelExport')
                                }}</el-button>
                        </div>
                    </el-form-item>
                </el-form>
                <el-alert :title="t('iotSetup.modelExistingHint')" type="info" :closable="false" />
            </template>
            <template v-else>
                <ThingModelDraft ref="draftRef" v-model:model-key="draftKey" v-model:document="draftDocument" />
                <el-alert :title="t('iotSetup.modelNewHint')" type="info" :closable="false" />
            </template>
            <el-alert :title="t('iotSetup.componentKeyHint', { title: derivedTitle })" type="info" :closable="false" />
        </template>
        <ComponentPointTemplate v-else :key="modelId" :model-value="properties" :document="document" :driver="driver"
            @update:model-value="properties = $event" />
        <template #footer>
            <el-button @click="emit('cancel')">{{ t('iotSetup.cancel') }}</el-button>
            <el-button v-if="step > 0" @click="step--">{{ t('iotSetup.previous') }}</el-button>
            <el-button type="primary" :loading="saving || publishing" @click="next">{{
                t(step === 2 ? 'iotSetup.save' : 'iotSetup.next')
                }}</el-button>
        </template>
    </el-dialog>
</template>
<script setup lang="ts">
import { Download } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComponentDefinition, ComponentProperty, DriverDescriptor, ModelDocument } from '../shared/types.ts'
import ThingModelDraft from '../thing-model/ThingModelDraft.vue'
import { isOutdated, latestVersions, modelOptionLabel, withSelectedModels } from '../thing-model/modelLibrary.mjs'
import { downloadJsonFile, modelFileName } from '../thing-model/modelTransfer.mjs'
import { newThingModelDocument, parseThingModelRows } from '../thing-model/thingModelDocument.ts'
import ComponentPointTemplate from './ComponentPointTemplate.vue'
import ProtocolSelect from './ProtocolSelect.vue'
const props = defineProps<{
    drivers: DriverDescriptor[]
    models: ModelDocument[]
    /** 编辑已有组件时预填协议、物模型、标题与模板点位。 */
    initial?: ComponentDefinition
    /** 向导里新建/导入的物模型发布到租户模型库，返回带 id 的模型版本。 */
    publishModel: (key: string, document: string) => Promise<ModelDocument>
}>()
const emit = defineEmits<{
    apply: [component: ComponentDefinition]
    cancel: []
    search: [query: string]
}>()
const { t } = useI18n()
const step = ref(props.initial ? 1 : 0)
const error = ref('')
const saving = ref(false)
const publishing = ref(false)
const protocol = ref<{ driverId: string; protocolCode: string } | undefined>(
    props.initial ? { ...props.initial.protocol } : undefined
)
const modelId = ref(props.initial?.modelId ?? '')
const selectedModel = ref<ModelDocument | undefined>(
    props.models.find((model) => model.id === modelId.value)
)
const mode = ref<'new' | 'existing'>(props.initial ? 'existing' : 'new')
const draftKey = ref('')
const draftDocument = ref(
    newThingModelDocument(t('iotModels.defaultTitle'), t('iotModels.defaultProperty'))
)
const publishedModel = ref<ModelDocument>()
const publishedSignature = ref('')
const draftRef = ref<{ validate: () => string[] }>()
const properties = ref<ComponentProperty[]>([...(props.initial?.protocol.properties ?? [])])
const driver = computed(() =>
    props.drivers.find((item) => item.driverId === protocol.value?.driverId)
)
const modes = computed(() => [
    { label: t('iotSetup.modelModeNew'), value: 'new' },
    { label: t('iotSetup.modelModeExisting'), value: 'existing' }
])
const options = computed(() =>
    withSelectedModels(props.models, selectedModel.value ? [selectedModel.value] : [])
)
const latest = computed(() => latestVersions(options.value))
/** 模板点位只认已选/已发布的版本；新建模式必须先点「下一步」发布。 */
const document = computed(() => selectedModel.value)
const documentTitle = computed(() => {
    if (mode.value === 'existing') return selectedModel.value?.title || ''
    try {
        return parseThingModelRows(draftDocument.value).title || ''
    } catch {
        return ''
    }
})
/** 标题默认「协议 + 物模型」，用户不改就不用起名。 */
const derivedTitle = computed(() =>
    [driver.value?.name, documentTitle.value].filter(Boolean).join(' · ')
)
/** 编辑时只要协议和物模型没换，就沿用原标题，避免改地址顺手把名字改掉。 */
const title = computed(() => {
    const initial = props.initial
    if (!initial) return derivedTitle.value
    const unchanged =
        initial.modelId === modelId.value && initial.protocol.driverId === protocol.value?.driverId
    return unchanged && initial.title ? initial.title : derivedTitle.value
})
function modelLabel(item: ModelDocument) {
    return modelOptionLabel(item, latest.value)
}
/** 远程搜索会替换候选列表，已选版本必须继续留在下拉里，否则会显示裸 id。 */
watch(
    () => props.models,
    (list) => {
        if (!selectedModel.value) {
            selectedModel.value = list.find((model) => model.id === modelId.value)
            return
        }
        const fresh = list.find((model) => model.id === selectedModel.value?.id)
        if (fresh) selectedModel.value = fresh
    }
)
watch(mode, () => {
    error.value = ''
})
function selectProtocol(id: string) {
    const next = props.drivers.find((item) => item.driverId === id)
    if (!next) return
    protocol.value = { driverId: next.driverId, protocolCode: next.code }
    properties.value = []
    error.value = ''
}
function selectModel(id: string) {
    selectedModel.value = options.value.find((model) => model.id === id)
    modelId.value = id
    properties.value = []
    error.value = ''
}
function exportModel() {
    const model = selectedModel.value
    if (!model) return
    downloadJsonFile(modelFileName(model.key, model.version), model.document)
}
/** 先发布物模型再进入模板点位；同一份内容只发布一次，避免来回点“下一步”刷版本。 */
async function publishDraft() {
    const key = draftKey.value.trim()
    const document = draftDocument.value
    const signature = `${key}\n${document}`
    if (publishedSignature.value === signature && publishedModel.value) {
        selectedModel.value = publishedModel.value
        modelId.value = publishedModel.value.id
        step.value = 2
        return
    }
    publishing.value = true
    error.value = ''
    try {
        const model = await props.publishModel(key, document)
        publishedSignature.value = signature
        publishedModel.value = model
        selectedModel.value = model
        modelId.value = model.id
        properties.value = []
        step.value = 2
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        publishing.value = false
    }
}
async function next() {
    error.value = ''
    if (step.value === 0) {
        if (!protocol.value) {
            error.value = t('iotSetup.chooseProtocolFirst')
            return
        }
        step.value = 1
        return
    }
    if (step.value === 1) {
        if (mode.value === 'new') {
            const errors = draftRef.value?.validate() || []
            if (errors.length) {
                error.value = errors[0]
                return
            }
            await publishDraft()
            return
        }
        if (!modelId.value || !selectedModel.value) {
            error.value = t('iotSetup.chooseModelFirst')
            return
        }
        step.value = 2
        return
    }
    // 只提交填了地址的点位：只调过倍率/偏移的行仍留在表格里，发给后端会触发
    // “请填写点位地址”校验，也会让空行看起来像已配置。
    const configured = properties.value.filter(
        (point) => Boolean(point.readAddress?.trim() || point.writeAddress?.trim())
    )
    if (!configured.length) {
        error.value = t('iotSetup.needOnePoint')
        return
    }
    saving.value = true
    emit('apply', {
        id: props.initial?.id ?? '',
        key: props.initial?.key ?? '',
        title: title.value,
        modelId: modelId.value,
        protocol: { ...protocol.value!, properties: configured }
    })
}
defineExpose({ saved: () => (saving.value = false), fail: (message: string) => ((saving.value = false), (error.value = message)) })
</script>
<style scoped>
.steps {
    margin-bottom: 20px;
}

.error {
    margin-bottom: 16px;
}

.notice {
    margin-bottom: 16px;
}

.model-mode {
    margin-bottom: 16px;
}

.model-picker {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
}

.model-picker .el-select {
    flex: 1;
}

.old-tag {
    margin-left: 8px;
}

.el-select {
    width: 100%;
}
</style>
