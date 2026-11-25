<template>
    <section class="model-editor">
        <div class="toolbar">
            <strong>{{ t('iotModels.editing') }}</strong>
            <el-tag v-if="model" type="info">{{ t('iotModels.newVersion') }}</el-tag>
            <div class="actions">
                <el-button @click="cancel">{{ t('iotModels.cancel') }}</el-button>
                <el-button type="primary" :loading="busy" @click="publish">{{
                    t('iotModels.publish')
                    }}</el-button>
            </div>
        </div>
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <ThingModelDraft ref="draftRef" v-model:model-key="key" v-model:document="document" :key-disabled="!!model"
            :before-import="beforeLeave" />
    </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ModelDocument } from '../shared/types.ts'
import { newThingModelDocument } from './thingModelDocument.ts'
import ThingModelDraft from './ThingModelDraft.vue'
const props = defineProps<{
    model?: ModelDocument
    busy: boolean
    error: string
    /** 从文件导入时预填：模型标识来自文件名，文档来自文件内容。 */
    initialKey?: string
    initialDocument?: string
}>()
const emit = defineEmits<{ publish: [key: string, document: string]; cancel: [] }>()
const { t } = useI18n()
const key = ref(props.model?.key || props.initialKey || '')
const initial =
    props.model?.document ||
    props.initialDocument ||
    newThingModelDocument(t('iotModels.defaultTitle'), t('iotModels.defaultProperty'))
const document = ref(initial)
const draftRef = ref<{ validate: () => string[]; flushEdits: () => void }>()
async function beforeLeave() {
    draftRef.value?.flushEdits()
    if (document.value === initial && key.value === (props.model?.key || props.initialKey || '')) return true
    try {
        await ElMessageBox.confirm(t('iotModels.draftConfirm'), t('iotModels.editing'), {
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
        ElMessage.error(errors[0])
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
