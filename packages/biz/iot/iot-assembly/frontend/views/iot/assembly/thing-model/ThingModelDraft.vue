<!--
  物模型草稿编辑器：模型键 + 表格/JSON + 导入/导出。
  组件向导与模型库共用这一份，避免“新建组件”和“新建模型”各自维护一套导入导出。
-->
<template>
    <section class="thing-model-draft">
        <div class="draft-toolbar">
            <label class="key-field">
                <span>{{ t('iotModels.modelKey') }}</span>
                <el-input v-model="key" :aria-label="t('iotModels.modelKey')" :placeholder="t('iotModels.modelKeyHint')"
                    :disabled="keyDisabled" />
            </label>
            <div class="draft-actions">
                <el-segmented v-model="mode" :options="modes" />
                <el-button :icon="Upload" @click="fileInput?.click()">{{ t('iotModels.import') }}</el-button>
                <el-button :icon="Download" @click="exportDocument">{{ t('iotModels.exportDraft') }}</el-button>
            </div>
        </div>
        <ThingModelEditor v-if="mode === 'grid'" ref="editorRef" v-model="document" class="body" />
        <el-input v-else v-model="document" :aria-label="t('iotModels.json')" class="body source" type="textarea"
            :rows="20" />
        <input ref="fileInput" type="file" accept="application/json,.json,.tm.json" hidden @change="importDocument" />
    </section>
</template>
<script setup lang="ts">
import { Download, Upload } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ThingModelEditor from './ThingModelEditor.vue'
import { downloadJsonFile, isValidModelKey, modelFileName } from './modelTransfer.mjs'
import { parseThingModelRows } from './thingModelDocument.ts'

const props = defineProps<{ keyDisabled?: boolean; beforeImport?: () => Promise<boolean> }>()
// 不能用 `key` 作 model 名：Vue 会把组件标签上的 key 当 vnode 特殊属性消费掉，
// 父级传值到不了 props，且值变化会让本组件被重新挂载（输入丢失）。
const key = defineModel<string>('modelKey', { required: true })
const document = defineModel<string>('document', { required: true })
const { t } = useI18n()
const mode = ref<'grid' | 'json'>('grid')
const modes = computed(() => [
    { label: t('iotModels.grid'), value: 'grid' },
    { label: t('iotModels.json'), value: 'json' }
])
const fileInput = ref<HTMLInputElement>()
const editorRef = ref<{ validate: () => string[]; flushEdits: () => void }>()

/** 返回第一条校验错误；表格编辑先提交 pending 单元格，JSON 模式至少校验可解析。 */
function validate(): string[] {
    editorRef.value?.flushEdits()
    const errors = mode.value === 'grid' ? editorRef.value?.validate() || [] : []
    const modelKey = key.value?.trim() ?? ''
    if (!modelKey) errors.unshift(t('iotModels.keyRequired'))
    else if (!isValidModelKey(modelKey)) errors.unshift(t('iotModels.keyInvalid'))
    if (mode.value === 'json') {
        try {
            parseThingModelRows(document.value)
        } catch {
            errors.push(t('iotModels.invalidImport'))
        }
    }
    return errors
}

async function importDocument(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
        const text = await file.text()
        if (props.beforeImport && !(await props.beforeImport())) return
        document.value = text
        try {
            parseThingModelRows(text)
            mode.value = 'grid'
            ElMessage.success(t('iotModels.imported'))
        } catch {
            mode.value = 'json'
            ElMessage.warning(t('iotModels.invalidImport'))
        }
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
        if (fileInput.value) fileInput.value.value = ''
    }
}

function flushEdits() {
    editorRef.value?.flushEdits()
}
function exportDocument() {
    flushEdits()
    downloadJsonFile(modelFileName(key.value), document.value)
}

defineExpose({ validate, flushEdits })
</script>
<style scoped>
.thing-model-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
}

.draft-toolbar {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.key-field {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 320px;
}

.key-field .el-input {
    flex: 1;
}

.draft-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.body {
    min-height: 360px;
}

.source :deep(textarea) {
    font-family: monospace;
}
</style>
