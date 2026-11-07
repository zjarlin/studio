<!-- 部件页：只有由多个可独立寻址的部件组成的产品/设备才需要在这里添加部件。 -->
<template>
  <div v-if="config" class="components-page">
    <div class="components-toolbar components-toolbar--instances">
      <div class="heading">
        <span class="toolbar-label">部件</span>
        <span class="hint">本体之外的独立部件（如钢化炉的电表、三色灯）。</span>
      </div>
      <el-button type="primary" :icon="Plus" @click="addComponent">添加部件</el-button>
    </div>
    <LegacyProductSetup
      v-if="
        context.kind === 'product' &&
        (config.connections.length ||
          config.properties.length ||
          config.actions.length ||
          config.events.length)
      "
      :model-value="config"
      @update:model-value="applyTemplate"
    />
    <el-empty
      v-if="!config.components.length"
      description="这个产品/设备就是它自己，没有部件。本体协议请在「模型」页配置。"
    />
    <template v-else>
      <ComponentList
        :components="config.components"
        :models="context.models.value"
        :drivers="context.drivers.value"
        @edit="editComponent"
        @remove="removeComponent"
      />
    </template>
    <ComponentEditor
      v-if="editing"
      :component="editing"
      :models="componentOptions"
      :drivers="context.drivers.value"
      :existing-keys="
        config.components
          .filter((_, index) => index !== editingIndex)
          .map((item) => `${item.key}.${item.instanceKey}`)
      "
      :auto-keys="editingIndex < 0"
      @search="searchModels"
      @apply="applyComponent"
      @cancel="editing = undefined"
    />

    <div class="components-toolbar">
      <span class="toolbar-label">能力一览</span>
      <el-button
        size="small"
        :disabled="context.dirty.value"
        :icon="Download"
        @click="exportDescription"
        >导出设备描述</el-button
      >
    </div>
    <el-table
      :data="context.affordances.value"
      max-height="400"
      :empty-text="'暂无可用的属性、动作或事件，请先选择模型或添加部件'"
    >
      <el-table-column prop="key" label="完整标识" min-width="240" />
      <el-table-column prop="title" label="名称" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">{{
          { PROPERTY: '属性', ACTION: '动作', EVENT: '事件' }[row.kind]
        }}</template>
      </el-table-column>
    </el-table>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Plus, Download } from '@element-plus/icons-vue'
import type { AssemblyContext } from './useAssembly'
import { useI18n } from 'vue-i18n'
import type { AssemblyConfiguration, ComponentInstance } from './types'
import ComponentList from './ComponentList.vue'
import ComponentEditor from './ComponentEditor.vue'
import LegacyProductSetup from './LegacyProductSetup.vue'

const props = defineProps<{ context: AssemblyContext }>()
const configuration = props.context.configuration
function applyTemplate(value: AssemblyConfiguration) {
  configuration.value = value
}
const { t } = useI18n()
const editing = ref<ComponentInstance>()
const editingIndex = ref(-1)
const config = computed(() => props.context.configuration.value)
defineExpose({
  dirty: computed(() => !!editing.value),
  validate: () => !editing.value
})

/**
 * 部件行的选项直接取共享选项池：搜索后是「搜索结果 + 当前装配已选模型」，
 * 已选版本一定在里面，不会退化成裸 id。
 */
const componentOptions = computed(() => props.context.modelOptions.value)

/** 远程搜索：模型库跨产品共享，按关键词向服务端要，空关键词拉默认列表。 */
async function searchModels(keyword: string) {
  await props.context.searchModels(keyword)
}

// 部件键/实例键由所选模型推导，新部件先留空，避免默认值被当成真实身份。
function addComponent() {
  editingIndex.value = -1
  editing.value = { key: '', instanceKey: '', title: '', modelId: '' }
}
function editComponent(index: number) {
  editingIndex.value = index
  editing.value = config.value?.components[index]
}
function applyComponent(component: ComponentInstance) {
  if (!config.value) return
  if (editingIndex.value < 0) config.value.components.push(component)
  else config.value.components[editingIndex.value] = component
  editing.value = undefined
}
async function removeComponent(index: number) {
  if (!config.value) return
  try {
    await ElMessageBox.confirm(t('iotSetup.removeComponent'), t('iotSetup.remove'))
  } catch {
    return
  }
  const component = config.value.components[index]
  const prefix = `${component.key}.${component.instanceKey}.`
  config.value.components.splice(index, 1)
  config.value.properties = config.value.properties.filter((point) => !point.key.startsWith(prefix))
  config.value.actions = config.value.actions.filter((action) => !action.key.startsWith(prefix))
  config.value.events = config.value.events.filter((event) => !event.key.startsWith(prefix))
}

async function exportDescription() {
  const document = await props.context.describe()
  const url = URL.createObjectURL(document)
  const link = window.document.createElement('a')
  link.href = url
  link.download = `device-${props.context.view.value!.owner.id}.td.json`
  link.click()
  URL.revokeObjectURL(url)
}
</script>
<style scoped>
.components-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.components-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.components-toolbar--instances {
  justify-content: space-between;
}
.heading {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
