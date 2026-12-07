<!--
  组件向导：组件 = 一种协议 + 一个物模型。

  两种形态，语义不同：

  - **新建**：第一步选协议，第二步默认「新建 / 导入」物模型，也可以切到「选择已有」
    复用租户模型库里的版本；点保存时新建草稿先发布为模型库的一个版本。
  - **编辑**：编辑的是这个组件**当前指向的那一份物模型**，不提供「选择已有」，也不提供
    换协议 —— 组件标识由「协议码 + 模型标识」派生，换其中任何一个都会让标识变化，
    已装配设备里的点位键前缀随之分裂（实例保存的是当时的旧标识）。那不是「编辑」，
    而是「另一个组件」：要换协议或换物模型，请新建组件。改了内容就发布为同一模型键的
    下一版，组件标识与点位前缀不变；一个字都没改就只保存组件本身，不刷版本号。

  这里**没有**「模板点位」一步：组件只回答「有哪些属性」，寄存器地址、倍率与偏移
  是设备侧 plc4x 上下文的绑定，在设备「接入」页按实例填写（那里才有连接、从站与区）。
  组件是租户级共享的，把现场地址写在组件里会让「换一台表」变成「改一个所有人共用的定义」。
-->
<template>
    <!-- 物模型表格（标识/名称/类型/单位/只读/只写/字典/枚举/默认值/上下限）在 900px 里
         会被切掉后三列：两种形态都用 1180px，让「一眼看全一行属性」成立。 -->
    <el-dialog :model-value="true" :title="editing ? t('iotSetup.editComponent') : t('iotSetup.newComponent')"
        width="min(1180px, 96vw)" append-to-body :close-on-click-modal="false" class="component-wizard-dialog"
        @close="emit('cancel')">
        <el-steps v-if="!editing" :active="step" simple class="steps">
            <el-step :title="t('iotSetup.protocol')" />
            <el-step :title="t('iotSetup.model')" />
        </el-steps>
        <el-alert v-if="error" :title="error" type="error" :closable="false" class="error" />
        <!-- 第一步就把「单组件不可多协议」说清：这个约束决定了后面的建模方式
             （一台讲两种协议的设备要拆成两个组件），放到报错里才知道就晚了。 -->
        <el-alert v-if="!editing && step === 0" :title="t('iotSetup.singleProtocolNotice')" type="info"
            :closable="false" class="notice" />
        <ProtocolSelect v-if="!editing && step === 0" :drivers="drivers" :model-value="protocol?.driverId"
            @update:model-value="selectProtocol" />
        <!-- 编辑：协议只读（换协议请新建组件），直接铺开当前物模型的编辑器，没有模型库下拉。
             这一屏只保留协议标签：编辑约束写在向导注释里，不占界面。 -->
        <template v-else-if="editing">
            <p class="edit-summary">
                <el-tag size="small" type="info">{{ driver?.name || protocol?.protocolCode || '—' }}</el-tag>
            </p>
            <ThingModelDraft v-if="selectedModel" ref="draftRef" v-model:model-key="draftKey"
                v-model:document="draftDocument" key-locked />
            <el-alert v-else :title="t('iotSetup.modelLoadFailed')" type="error" :closable="false" />
        </template>
        <template v-else>
            <el-segmented v-model="mode" :options="modes" class="model-mode" />
            <template v-if="mode === 'existing'">
                <el-form label-position="top">
                    <el-form-item :label="t('iotSetup.model')">
                        <div class="model-picker">
                            <el-select :model-value="modelId" filterable remote
                                :remote-method="(query: string) => emit('search', query)"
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
        <template #footer>
            <el-button @click="emit('cancel')">{{ t('iotSetup.cancel') }}</el-button>
            <el-button v-if="!editing && step > 0" @click="back">{{ t('iotSetup.previous') }}</el-button>
            <el-button type="primary" :loading="saving || publishing" @click="next">{{
                t(editing || step === 1 ? 'iotSetup.save' : 'iotSetup.next')
                }}</el-button>
        </template>
    </el-dialog>
</template>
<script setup lang="ts">
import { Download } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComponentDefinition, DriverDescriptor, ModelDocument } from '../shared/types.ts'
import ThingModelDraft from '../thing-model/ThingModelDraft.vue'
import { isOutdated, latestVersions, modelOptionLabel, withSelectedModels } from '../thing-model/modelLibrary.mjs'
import { downloadJsonFile, modelFileName } from '../thing-model/modelTransfer.mjs'
import {
    newThingModelDocument,
    parseThingModelRows,
    sameThingModelDocument
} from '../thing-model/thingModelDocument.ts'
import ProtocolSelect from './ProtocolSelect.vue'
const props = defineProps<{
    drivers: DriverDescriptor[]
    models: ModelDocument[]
    /** 编辑已有组件时预填协议、物模型与标题。 */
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
const editing = computed(() => props.initial !== undefined)
// 编辑已有组件不走向导步骤：协议固定，界面只有「当前物模型」一屏。
const step = ref(0)
const error = ref('')
const saving = ref(false)
const publishing = ref(false)
const protocol = ref<{ driverId: string; protocolCode: string } | undefined>(
    props.initial ? { ...props.initial.protocol } : undefined
)
const modelId = ref(props.initial?.modelId ?? '')
/**
 * 编辑时这份物模型就从组件当前的 `modelId` 取，不从下拉里挑。
 *
 * 抽屉在打开向导前会按 id 补取「最新版本列表带不出的历史版本」，所以这里通常已经命中；
 * 仍未命中时保持 `undefined`，由模板给出明确错误并挡住保存，而不是把空文档当成新版本发布。
 */
const initialModel = computed(() =>
    props.initial ? props.models.find((model) => model.id === props.initial?.modelId) : undefined
)
const selectedModel = ref<ModelDocument | undefined>(initialModel.value)
const mode = ref<'new' | 'existing'>(props.initial ? 'existing' : 'new')
const draftKey = ref(initialModel.value?.key ?? '')
const draftDocument = ref(
    initialModel.value?.document ?? (props.initial ? '' : newThingModelDocument(t('iotModels.defaultTitle'), t('iotModels.defaultProperty')))
)
const publishedModel = ref<ModelDocument>()
const publishedSignature = ref('')
/** 编辑器句柄：`validate()` 校验并提交 pending 单元格，`flushEdits()` 只提交（改「上一步」用）。 */
const draftRef = ref<{ validate: () => string[]; flushEdits?: () => void }>()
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
/**
 * 组件标题的派生源：编辑态读**草稿文档**里的标题（用户可能刚改了物模型标题），
 * 不是库里那一版的旧标题 —— 否则改完标题、组件名还是旧的。
 */
const documentTitle = computed(() => {
    if (!editing.value && mode.value === 'existing') return selectedModel.value?.title || ''
    // 编辑态在模型取回来之前草稿是空串：`parseThingModelRows('')` 会给「设备模型」这个
    // 默认标题，照抄会把组件名显示成它。空草稿一律回落到库里那一版的标题。
    if (draftDocument.value.trim() === '') return selectedModel.value?.title || ''
    try {
        return parseThingModelRows(draftDocument.value).title || ''
    } catch {
        return selectedModel.value?.title || ''
    }
})
/**
 * 标题取物模型标题，**不拼协议**。
 *
 * 协议在组件库里是一列（`protocolTitle()` 按 `driverId` 解析展示名），勾选表、
 * 装配明细、接入页导航也都把它并排展示。再把「协议名 · 」写进标题，等于同一事实
 * 存两份：换协议要改标题、按协议名搜索又会命中标题，而用户在「组件」列看到的
 * 永远是一个带协议前缀的串。所以这里的派生规则只有「物模型标题」一项；
 * 真需要区分同名模型时，靠物模型标题本身区分，不靠前缀。
 */
const derivedTitle = computed(() => documentTitle.value)
/**
 * 编辑时只有物模型标题变了才重新派生标题：只改属性/单位这类内容不该顺手把组件
 * 改名（标题是组件库与勾选表里认的那一行，静默改名比留着旧名更难排查）。
 */
const title = computed(() => {
    const initial = props.initial
    if (!initial) return derivedTitle.value
    const renamed = (initialModel.value?.title || '') !== documentTitle.value
    return renamed ? derivedTitle.value : initial.title || derivedTitle.value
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
            // 编辑时模型是抽屉后补进来的：编辑器要等它到位再铺文档，不能停在空白草稿上。
            if (selectedModel.value && editing.value && draftDocument.value === '') {
                draftDocument.value = selectedModel.value.document
                draftKey.value = selectedModel.value.key
            }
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
    error.value = ''
}
function selectModel(id: string) {
    selectedModel.value = options.value.find((model) => model.id === id)
    modelId.value = id
    error.value = ''
}
function exportModel() {
    const model = selectedModel.value
    if (!model) return
    downloadJsonFile(modelFileName(model.key, model.version), model.document)
}
/** 新建模式的物模型要先发布到模型库；同一份内容只发布一次，避免来回点「下一步」刷版本。 */
async function publishDraft(): Promise<boolean> {
    const key = draftKey.value.trim()
    const document = draftDocument.value
    const signature = `${key}\n${document}`
    if (publishedSignature.value === signature && publishedModel.value) {
        selectedModel.value = publishedModel.value
        modelId.value = publishedModel.value.id
        return true
    }
    publishing.value = true
    error.value = ''
    try {
        const model = await props.publishModel(key, document)
        publishedSignature.value = signature
        publishedModel.value = model
        selectedModel.value = model
        modelId.value = model.id
        return true
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        return false
    } finally {
        publishing.value = false
    }
}
/** 提交组件定义：只有协议种类与物模型，地址留给设备接入页。 */
function submit() {
    emit('apply', {
        id: props.initial?.id ?? '',
        key: props.initial?.key ?? '',
        title: title.value,
        modelId: modelId.value,
        // `properties` 恒空：旧版本的模板地址在这里被显式丢掉，
        // 免得「编辑一次组件」之后又把现场地址写回租户级定义。
        protocol: { ...protocol.value!, properties: [] }
    })
    saving.value = true
}
/**
 * 编辑保存：先看物模型改没改。
 *
 * 没改就沿用原 `modelId`，一次保存不产生空版本；改了才发布「同一模型键的下一版」——
 * 模型键不变，组件标识（协议 + 模型标识）也不变，已装配实例的点位前缀原地续上。
 */
async function saveEditedModel() {
    const current = selectedModel.value
    if (!props.initial || !current) {
        error.value = t('iotSetup.modelLoadFailed')
        return
    }
    const errors = draftRef.value?.validate() || []
    if (errors.length) {
        error.value = errors[0]
        return
    }
    if (sameThingModelDocument(draftDocument.value, current.document)) {
        submit()
        return
    }
    // 键锁在库里那一条：改标题只发布新版本，不换模型标识。
    draftKey.value = current.key
    if (!(await publishDraft())) return
    submit()
}
/**
 * 上一步：先把网格里正在编辑的单元格提交，再回协议步骤。
 *
 * 回退会卸载物模型编辑器（新模式的草稿模板也一样），不 flush 的话「刚敲进单元格、
 * 还没失焦」的值会随卸载一起消失，用户会以为「上一步再下一步」把改动吞了。
 */
function back() {
    draftRef.value?.flushEdits?.()
    error.value = ''
    step.value = 0
}
async function next() {
    error.value = ''
    if (editing.value) {
        await saveEditedModel()
        return
    }
    if (step.value === 0) {
        if (!protocol.value) {
            error.value = t('iotSetup.chooseProtocolFirst')
            return
        }
        step.value = 1
        return
    }
    if (mode.value === 'new') {
        const errors = draftRef.value?.validate() || []
        if (errors.length) {
            error.value = errors[0]
            return
        }
        if (!(await publishDraft())) return
    }
    if (!modelId.value || !selectedModel.value) {
        error.value = t('iotSetup.chooseModelFirst')
        return
    }
    submit()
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

.edit-summary {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 12px;
    font-size: 13px;
    color: var(--el-text-color-regular);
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

<style>
/* `el-dialog` 默认 teleport 到 body，它内部的 `__header/__body/__footer`
   由 ElDialog 自己渲染，不带本组件的 scope id —— 写在 `<style scoped>` 里
   的选择器一条都命中不了（实测 `.el-dialog__body` 的 max-height 仍是 none）。
   所以限高必须落在带类名的**非 scoped** 块里，靠 `.component-wizard-dialog`
   把自己圈住，不去影响别的弹窗。

   高度用 flex 让浏览器分配，而不是手算 header / footer 的像素：手算版漏掉了
   `el-dialog` 自己 15vh 的顶部外边距，超高内容时按钮会被挤出 900px 视口（实测
   footer 底边到 919）。这里只给整窗一个上限，正文吃掉剩下的部分并在内部滚动，
   标题与「取消 / 校验并保存」始终在视口内。 */
.component-wizard-dialog {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - var(--el-dialog-margin-top, 15vh) - 60px);
}

.component-wizard-dialog .el-dialog__body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
}
</style>
