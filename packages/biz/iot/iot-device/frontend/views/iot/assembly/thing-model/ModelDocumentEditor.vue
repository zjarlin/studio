<template>
    <section class="model-editor">
        <div class="toolbar">
            <strong>{{ t('iotModels.editing') }}</strong>
            <UiTag v-if="model" type="info">{{ t('iotModels.newVersion') }}</UiTag>
            <div class="actions">
                <UiButton @click="cancel">{{ t('iotModels.cancel') }}</UiButton>
                <UiButton type="primary" :loading="busy" @click="publish">{{
                    t('iotModels.publish')
                    }}</UiButton>
            </div>
        </div>
        <UiAlert v-if="error" :title="error" type="error" :closable="false" />
        <ThingModelDraft ref="draftRef" v-model:model-key="key" v-model:document="document" :key-locked="!!model"
            :before-import="beforeLeave" />
    </section>
</template>
<script setup lang="ts">
import { UiTag, UiButton, UiAlert } from '@zjarlin/ui-overlay'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ModelDocument } from '../shared/types.ts'
import { newThingModelDocument } from './thingModelDocument.ts'
import ThingModelDraft from './ThingModelDraft.vue'
const props = defineProps<{
    model?: ModelDocument
    busy: boolean
    error: string
    /** 从文件导入时的文档内容。标识**不**从文件名取：它由文档标题派生，见 `ThingModelDraft`。 */
    initialDocument?: string
}>()
const emit = defineEmits<{ publish: [key: string, document: string]; cancel: [] }>()
const { t } = useI18n()
// 已有模型：键定稿在库里那一条；新草稿：键由标题派生，`ThingModelDraft` 会在 watcher 里写入。
const key = ref(props.model?.key || '')
const initial =
    props.model?.document ||
    props.initialDocument ||
    newThingModelDocument(t('iotModels.defaultTitle'), t('iotModels.defaultProperty'))
const document = ref(initial)
const draftRef = ref<{ validate: () => string[]; flushEdits: () => void }>()
async function beforeLeave() {
    draftRef.value?.flushEdits()
    if (document.value === initial && key.value === (props.model?.key || '')) return true
    try {
        await useMessageBox().confirm(t('iotModels.draftConfirm'), t('iotModels.editing'), {
            confirmButtonText: t('iotModels.discard'),
            cancelButtonText: t('iotModels.keep'),
            type: 'warning'
        })
        return true
    } catch {
        return false
    }
}
async function cancel() {
    if (await beforeLeave()) emit('cancel')
}
function publish() {
    const errors = draftRef.value?.validate() || []
    if (errors.length) {
        useMessage().error(errors[0])
        return
    }
    emit('publish', key.value.trim(), document.value)
}
defineExpose({ beforeLeave })
</script>
<style scoped>
.model-editor {
    min-height: 600px;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.toolbar,
.actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
}
.actions {
    margin-left: auto;
}
</style>
