<!-- 组件页：设备所属产品与模板套用、组件实例装配与扁平化能力一览。 -->
<template>
  <div v-if="config" class="components-page">
    <div v-if="context.kind === 'device'" class="components-toolbar">
      <span class="toolbar-label">所属产品</span>
      <el-select
        v-model="config.productId"
        filterable
        clearable
        placeholder="草稿可不选；启用前必须选择"
        class="product-select"
      >
        <el-option
          v-for="product in products"
          :key="product.id"
          :value="String(product.id)"
          :label="product.name"
        />
      </el-select>
      <el-button
        :disabled="!config.productId"
        :loading="applying"
        :icon="MagicStick"
        @click="applyProduct"
        >应用产品模板</el-button
      >
    </div>

    <div class="components-toolbar components-toolbar--instances">
      <span class="toolbar-label">组件实例</span>
      <el-button size="small" :icon="Plus" @click="addComponent">添加组件实例</el-button>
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
    <ComponentList
      :components="config.components"
      :models="context.models.value"
      :drivers="context.drivers.value"
      @edit="editComponent"
      @remove="removeComponent"
    />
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
      :empty-text="'暂无可用的属性、动作或事件，请先选择模型或添加组件'"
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
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Download, MagicStick } from '@element-plus/icons-vue'
import request from '@/config/axios'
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
const products = ref<{ id: string; name: string }[]>([])
const applying = ref(false)
defineExpose({
  dirty: computed(() => !!editing.value),
  validate: () => !editing.value
})

const searching = ref(false)

/**
 * 组件行的选项直接取共享选项池：搜索后是「搜索结果 + 当前装配已选模型」，
 * 组件行已选的版本一定在里面，不会退化成裸 id。
 */
const componentOptions = computed(() => props.context.modelOptions.value)

/** 远程搜索：模型库跨产品共享，按关键词向服务端要，空关键词拉默认列表。 */
async function searchModels(keyword: string) {
  searching.value = true
  try {
    await props.context.searchModels(keyword)
  } finally {
    searching.value = false
  }
}

function addComponent() {
  editingIndex.value = -1
  editing.value = {
    key: 'component',
    instanceKey: `instance${(config.value?.components.length || 0) + 1}`,
    title: '',
    modelId: ''
  }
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

async function applyProduct() {
  if (!config.value?.productId) return
  try {
    await ElMessageBox.confirm(
      '将用产品模板替换当前装配并停止采集，既有历史数据仍保留。',
      '应用产品模板'
    )
  } catch {
    return
  }
  applying.value = true
  try {
    await props.context.applyProduct(config.value.productId)
    ElMessage.success('已复制产品模板，可按实际设备调整')
  } finally {
    applying.value = false
  }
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

onMounted(async () => {
  if (props.context.kind === 'device') {
    const response = await request.get<{ list: typeof products.value }>({
      url: '/iot/product/page',
      params: { pageNo: 1, pageSize: 100 }
    })
    products.value = response.list
  }
})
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
.toolbar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}
.product-select {
  width: 320px;
  max-width: 100%;
}
.model-option__title {
  margin-right: 8px;
}
.model-option__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
