<template>
  <section class="model-editor">
    <div class="toolbar">
      <strong>{{ t('iotModels.editing') }}</strong>
      <el-tag v-if="model" type="info">{{ t('iotModels.newVersion') }}</el-tag>
      <div class="actions">
        <el-segmented v-model="mode" :options="modes" />
        <el-button @click="fileInput?.click()">{{ t('iotModels.import') }}</el-button>
        <el-button @click="cancel">{{ t('iotModels.cancel') }}</el-button>
        <el-button type="primary" :loading="busy" @click="publish">{{
          t('iotModels.publish')
        }}</el-button>
      </div>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <label class="key-field"
      ><span>{{ t('iotModels.modelKey') }}</span
      ><el-input
        v-model="key"
        :aria-label="t('iotModels.modelKey')"
        :placeholder="t('iotModels.modelKeyHint')"
        :disabled="!!model"
    /></label>
    <ThingModelEditor v-if="mode === 'grid'" ref="editorRef" v-model="document" class="body" />
    <el-input
      v-else
      v-model="document"
      :aria-label="t('iotModels.json')"
      class="body source"
      type="textarea"
      :rows="20"
    />
    <input
      ref="fileInput"
      type="file"
      accept="application/json,.json,.tm.json"
      hidden
      @change="importModel"
    />
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import ThingModelEditor from './ThingModelEditor.vue'
import type { ModelDocument } from './types'
import { parseThingModelRows } from './thingModelDocument'
const props = defineProps<{ model?: ModelDocument; busy: boolean; error: string }>()
const emit = defineEmits<{ publish: [key: string, document: string]; cancel: [] }>()
const { t } = useI18n()
const key = ref(props.model?.key || '')
const initial =
  props.model?.document ||
  JSON.stringify(
    {
      '@context': 'https://www.w3.org/2022/wot/td/v1.1',
      '@type': 'tm:ThingModel',
      title: t('iotModels.defaultTitle'),
      properties: {
        temperature: { title: t('iotModels.defaultProperty'), type: 'number', readOnly: true }
      },
      actions: {},
      events: {}
    },
    null,
    2
  )
const document = ref(initial)
const mode = ref<'grid' | 'json'>('grid')
const modes = computed(() => [
  { label: t('iotModels.grid'), value: 'grid' },
  { label: t('iotModels.json'), value: 'json' }
])
const fileInput = ref<HTMLInputElement>()
const editorRef = ref<{ validate: () => string[]; flushEdits: () => void }>()
async function beforeLeave() {
  editorRef.value?.flushEdits()
  if (document.value === initial && key.value === (props.model?.key || '')) return true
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
  editorRef.value?.flushEdits()
  const errors = mode.value === 'grid' ? editorRef.value?.validate() || [] : []
  if (errors.length || !key.value.trim()) {
    ElMessage.error(errors[0] || t('iotModels.keyRequired'))
    return
  }
  emit('publish', key.value.trim(), document.value)
}
async function importModel(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    if (!(await beforeLeave())) return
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
.actions,
.key-field {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.actions {
  margin-left: auto;
}
.key-field .el-input {
  width: min(360px, 100%);
}
.body {
  flex: 1;
  min-height: 400px;
}
.source :deep(textarea) {
  font-family: monospace;
}
</style>
