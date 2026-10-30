<!-- 模型页：组件物模型的版本选择与内联编辑工作台；组件装配在 AssemblyComponents.vue。 -->
<template>
  <div v-if="config" class="model-page">
    <div class="model-toolbar">
      <div class="model-toolbar__select">
        <span class="toolbar-label">组件物模型</span>
        <el-select
          :model-value="config.modelId || ''"
          filterable
          remote
          :remote-method="searchModels"
          :loading="searching"
          clearable
          placeholder="输入模型键或标题搜索，可复用其它产品已发布的模型"
          class="model-select"
          :disabled="editing"
          @focus="searchModels('')"
          @change="onSelectModel"
        >
          <el-option
            v-for="model in optionModels"
            :key="model.id"
            :value="model.id"
            :label="modelOptionLabel(model, latest)"
          >
            <span class="model-option__title">{{ model.title }}</span>
            <span class="model-option__meta"
              >{{ model.key }} · v{{ model.version
              }}<template v-if="isOutdated(model, latest)"> · 旧版</template></span
            >
          </el-option>
        </el-select>
      </div>
      <div class="model-toolbar__actions">
        <template v-if="!editing">
          <el-button :icon="Plus" @click="startCreate">新建模型</el-button>
          <el-button :disabled="!config.modelId" :icon="EditPen" @click="startNewVersion"
            >编辑新版本</el-button
          >
          <el-button :disabled="!config.modelId" :icon="Download" @click="exportModel"
            >导出模型</el-button
          >
        </template>
        <template v-else>
          <el-segmented v-model="editorMode" :options="modeOptions" size="default" />
          <el-button :icon="Upload" @click="fileInput?.click()">导入 JSON</el-button>
          <el-button :icon="RefreshLeft" @click="cancelEdit">取消</el-button>
          <el-button type="primary" :icon="Promotion" :loading="publishing" @click="publish"
            >发布并选择</el-button
          >
        </template>
      </div>
    </div>

    <div v-if="editing" class="model-workbench">
      <div class="meta-bar">
        <label class="meta-field meta-field--key">
          <span class="meta-label">模型键</span>
          <el-input v-model="modelKey" size="small" placeholder="例如 powerMeter" />
        </label>
        <!-- 网格模式时，标题/描述由编辑器内的元数据条承载 -->
        <template v-if="editorMode === 'json'">
          <span class="meta-note">标题与描述在 JSON 源码中编辑</span>
        </template>
      </div>
      <ThingModelEditor
        v-if="editorMode === 'grid'"
        ref="editorRef"
        v-model="document"
        class="workbench-body"
      />
      <el-input
        v-else
        v-model="document"
        class="workbench-body workbench-source"
        type="textarea"
        resize="none"
      />
    </div>

    <el-empty
      v-else-if="!config.modelId"
      class="model-empty"
      description="尚未选择组件物模型，可新建模型或选择已发布的模型版本"
    />
    <div v-else class="model-summary">
      <span class="model-summary__name">{{ selectedLabel }}</span>
      <span v-if="selectedDescription" class="model-summary__desc">{{ selectedDescription }}</span>
      <span class="model-summary__hint"
        >模型内容为已发布版本，可通过「编辑新版本」或「导出模型」查看</span
      >
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="application/json,.json,.tm.json"
      hidden
      @change="importModel"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, EditPen, Download, Upload, RefreshLeft, Promotion } from '@element-plus/icons-vue'
import type { AssemblyContext } from './useAssembly'
import ThingModelEditor from './ThingModelEditor.vue'
import { parseThingModelRows } from './thingModelDocument'
import { isOutdated, latestVersions, modelOptionLabel } from './modelLibrary.mjs'

interface EditorHandle {
  validate: () => string[]
  flushEdits: () => void
}

const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)

const editing = ref(false)
const publishing = ref(false)
const modelKey = ref('')
const document = ref('')
const originalDocument = ref('')
const editorMode = ref<'grid' | 'json'>('grid')
const modeOptions = [
  { label: '表格编辑', value: 'grid' },
  { label: 'JSON 源码', value: 'json' }
]
const editorRef = ref<EditorHandle>()
const fileInput = ref<HTMLInputElement>()

/** 每个模型键的最新版本号：选项上标出「旧版」，避免复用方选到历史版本。 */
const latest = computed(() => latestVersions(props.context.models.value))

/**
 * 下拉选项直接取 useAssembly 的选项池：初始是整库，搜索后收窄成
 * 「搜索结果 + 当前装配已选模型」，已选项不会因为搜索而消失。
 */
const optionModels = computed(() => props.context.modelOptions.value)
const searching = ref(false)

/** 远程搜索：模型库跨产品共享，按关键词向服务端要，空关键词拉默认列表。 */
async function searchModels(keyword: string) {
  searching.value = true
  try {
    await props.context.searchModels(keyword)
  } finally {
    searching.value = false
  }
}

const selectedModel = computed(() =>
  props.context.models.value.find((m) => m.id === config.value?.modelId)
)
const selectedLabel = computed(() => modelOptionLabel(selectedModel.value, latest.value))
const selectedDescription = computed(() => {
  const model = selectedModel.value
  if (!model) return ''
  try {
    return (JSON.parse(model.document).description as string) || ''
  } catch {
    return ''
  }
})

const emptyDocument = () =>
  JSON.stringify(
    {
      '@context': 'https://www.w3.org/2022/wot/td/v1.1',
      '@type': 'tm:ThingModel',
      title: '设备模型',
      properties: { temperature: { title: '温度', type: 'number', unit: '°C', readOnly: true } },
      actions: {},
      events: {}
    },
    null,
    2
  )

function beginEdit(key: string, content: string) {
  modelKey.value = key
  document.value = content
  originalDocument.value = content
  editorMode.value = 'grid'
  editing.value = true
}
function startCreate() {
  beginEdit('', emptyDocument())
}
function startNewVersion() {
  const selected = selectedModel.value
  if (!selected) return
  beginEdit(selected.key, JSON.stringify(JSON.parse(selected.document), null, 2))
}

/** 网格模式下先提交 pending 单元格编辑，再取最新文档内容用于脏检查。 */
function draftContent(): string {
  editorRef.value?.flushEdits()
  return document.value
}
const draftDirty = computed(
  () => editing.value && (modelKey.value !== '' || draftContent() !== originalDocument.value)
)

async function confirmDiscardDraft(action: string): Promise<boolean> {
  if (!draftDirty.value) return true
  try {
    await ElMessageBox.confirm(
      `当前编辑的模型草稿尚未发布，${action}会放弃草稿。`,
      '放弃模型草稿',
      {
        confirmButtonText: '放弃草稿',
        cancelButtonText: '继续编辑',
        type: 'warning'
      }
    )
    return true
  } catch {
    return false
  }
}

async function cancelEdit() {
  if (!(await confirmDiscardDraft('取消'))) return
  editing.value = false
}

async function onSelectModel(value: string) {
  if (!(await confirmDiscardDraft('切换模型'))) return
  if (config.value) config.value.modelId = value || undefined
}

/** 供 AssemblyWorkspace 在离开前调用：先提交网格中的 pending 编辑，再确认未发布草稿。 */
async function beforeLeave(): Promise<boolean> {
  if (!editing.value) return true
  editorRef.value?.flushEdits()
  return confirmDiscardDraft('离开')
}
defineExpose({ beforeLeave })

async function publish() {
  if (editorMode.value === 'grid') {
    const errors = editorRef.value?.validate() ?? []
    if (errors.length) {
      ElMessage.error(errors[0])
      return
    }
  }
  const key = modelKey.value.trim()
  if (!key) {
    ElMessage.error('请填写模型键')
    return
  }
  publishing.value = true
  try {
    const model = await props.context.publish(key, document.value)
    if (config.value) config.value.modelId = model.id
    editing.value = false
    ElMessage.success('模型已发布并选择，请保存装配')
  } catch {
    /* 请求层已提示，保留草稿供修正后重试 */
  } finally {
    publishing.value = false
  }
}

async function importModel(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  const text = await file.text()
  try {
    parseThingModelRows(text)
    if (!(await confirmDiscardDraft('导入'))) return
    document.value = text
    editorMode.value = 'grid'
    editing.value = true
    ElMessage.success('已导入物模型，可继续在表格中编辑')
  } catch (error) {
    if (!(await confirmDiscardDraft('导入'))) return
    document.value = text
    editorMode.value = 'json'
    editing.value = true
    ElMessage.warning(`导入内容无法在表格中解析，已切换为源码编辑：${(error as Error).message}`)
  } finally {
    if (fileInput.value) fileInput.value.value = ''
  }
}

function exportModel() {
  const selected = selectedModel.value
  if (!selected) return
  const url = URL.createObjectURL(new Blob([selected.document], { type: 'application/json' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = `${selected.key}.v${selected.version}.tm.json`
  link.click()
  URL.revokeObjectURL(url)
}
</script>
<style scoped>
.model-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-height: 0;
}
.model-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.model-toolbar__select {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}
.model-select {
  width: 420px;
  max-width: 100%;
}
.model-option__title {
  margin-right: 8px;
}
.model-option__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.model-toolbar__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.model-workbench {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.meta-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.meta-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.meta-field--key {
  flex: 0 1 280px;
}
.meta-field :deep(.el-input) {
  flex: 1;
}
.meta-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
.meta-note {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.workbench-body {
  flex: 1;
  min-height: 0;
}
.workbench-source {
  height: 100%;
}
.workbench-source :deep(.el-textarea__inner) {
  height: 100%;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.6;
}
.model-empty {
  flex: 1;
}
.model-summary {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
.model-summary__name {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.model-summary__desc {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.model-summary__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
