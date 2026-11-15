<!--
  组件库独立入口：组件 = 一种协议 + 一个物模型，租户内复用，不绑定任何产品。
  产品与设备只在「成套清单 / 装配」里勾选它，创建、编辑、删除都在这里。
-->
<template>
  <el-drawer
    :model-value="modelValue"
    :title="t('iotSetup.componentLibrary')"
    size="min(1080px, 96vw)"
    append-to-body
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="library">
      <div class="toolbar">
        <span class="hint">{{ t('iotSetup.componentLibraryHint') }}</span>
        <div class="actions">
          <el-input
            v-model="query"
            clearable
            class="search"
            :placeholder="t('iotSetup.searchComponent')"
          />
          <el-button :icon="Refresh" @click="load">{{ t('iotSetup.reloadLibrary') }}</el-button>
          <el-button type="primary" :icon="Plus" @click="create">{{ t('iotSetup.newComponent') }}</el-button>
        </div>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-table v-loading="loading" :data="rows" row-key="id" border :empty-text="t('iotSetup.emptyLibraryDrawer')">
        <el-table-column :label="t('iotSetup.component')" min-width="220">
          <template #default="{ row }">
            <strong>{{ row.title }}</strong>
            <div class="key">{{ row.key }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('iotAssembly.protocol')" min-width="140">
          <template #default="{ row }">{{ protocolTitle(row) }}</template>
        </el-table-column>
        <el-table-column :label="t('iotSetup.modelVersion')" min-width="180">
          <template #default="{ row }">{{ modelTitle(row.modelId) }}</template>
        </el-table-column>
        <el-table-column :label="t('iotSetup.mapping')" width="90" align="right">
          <template #default="{ row }">{{ row.protocol?.properties.length ?? 0 }}</template>
        </el-table-column>
        <el-table-column :label="t('iotAssembly.operation')" width="140">
          <template #default="{ row }">
            <el-button link type="primary" @click="edit(row)">{{ t('iotSetup.edit') }}</el-button>
            <el-button link type="danger" @click="remove(row)">{{ t('iotSetup.remove') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
      <ComponentWizard
        v-if="wizardVisible"
        ref="wizardRef"
        :initial="editing"
        :drivers="drivers"
        :models="models"
        :publish-model="publishModel"
        @search="searchModels"
        @apply="save"
        @cancel="closeWizard"
      />
    </div>
  </el-drawer>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import request from '@ui-kit/http'
import type { ComponentDefinition, DriverDescriptor, ModelDocument } from '../shared/types'
import ComponentWizard from './ComponentWizard.vue'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  /** 组件库变化后成品清单需要重新拉取，避免勾选表停留在旧条目。 */
  changed: []
}>()
const { t } = useI18n()
const library = ref<ComponentDefinition[]>([])
const drivers = ref<DriverDescriptor[]>([])
const models = ref<ModelDocument[]>([])
const query = ref('')
const loading = ref(false)
const error = ref('')
const editing = ref<ComponentDefinition>()
const wizardVisible = ref(false)
const wizardRef = ref<{ fail: (message: string) => void }>()

const rows = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return keyword
    ? library.value.filter((entry) => [entry.title, entry.key].join(' ').toLowerCase().includes(keyword))
    : library.value
})

function protocolTitle(entry: ComponentDefinition) {
  const driver = drivers.value.find((item) => item.driverId === entry.protocol?.driverId)
  return driver?.name || entry.protocol?.protocolCode || '—'
}
function modelTitle(id: string) {
  const model = models.value.find((item) => item.id === id)
  return model ? `${model.title} · v${model.version}` : id
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    library.value = await request.get<ComponentDefinition[]>({ url: '/iot/component' })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}
/** 向导里新建/导入的物模型先发布到租户模型库，再回到向导继续填模板点位。 */
async function publishModel(key: string, document: string) {
  const model = await request.post<ModelDocument>({
    url: '/iot/component/models',
    data: { key, document }
  })
  models.value = [model, ...models.value.filter((item) => item.id !== model.id)]
  return model
}
async function loadOptions() {
  const [relation, found] = await Promise.all([
    request.get<{ drivers: DriverDescriptor[] }>({ url: '/iot/component/protocols' }),
    request.get<ModelDocument[]>({ url: '/iot/component/models' })
  ])
  drivers.value = relation.drivers
  models.value = found
}
/** 物模型库是租户级共享的：按关键词走服务端过滤，避免把上千个版本灌进下拉。 */
async function searchModels(keyword: string) {
  models.value = await request.get<ModelDocument[]>({
    url: '/iot/component/models',
    params: keyword.trim() ? { keyword: keyword.trim() } : {}
  })
}
function create() {
  editing.value = undefined
  wizardVisible.value = true
}
async function edit(entry: ComponentDefinition) {
  editing.value = entry
  error.value = ''
  // 旧组件可能固定的是历史版本，未被「最新版本」列表带出；按 id 取回后再打开向导。
  if (!models.value.some((model) => model.id === entry.modelId)) {
    try {
      const model = await request.get<ModelDocument>({
        url: `/iot/component/models/${encodeURIComponent(entry.modelId)}`
      })
      models.value = [model, ...models.value]
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }
  wizardVisible.value = true
}
function closeWizard() {
  wizardVisible.value = false
  editing.value = undefined
}
async function save(definition: ComponentDefinition) {
  error.value = ''
  try {
    await request.post<ComponentDefinition>({
      url: '/iot/component',
      data: {
        id: editing.value?.id,
        title: definition.title,
        modelId: definition.modelId,
        protocol: definition.protocol
      }
    })
    closeWizard()
    await load()
    emit('changed')
    ElMessage.success(t('iotSetup.componentSaved'))
  } catch (cause) {
    wizardRef.value?.fail(cause instanceof Error ? cause.message : String(cause))
  }
}
async function remove(entry: ComponentDefinition) {
  try {
    await ElMessageBox.confirm(
      t('iotSetup.removeComponentConfirm', { title: entry.title }),
      t('iotSetup.removeComponent'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  error.value = ''
  try {
    await request.delete({ url: `/iot/component/${entry.id}` })
    await load()
    emit('changed')
    ElMessage.success(t('iotSetup.componentRemoved'))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    void Promise.all([load(), loadOptions()])
  }
)
onMounted(() => {
  if (props.modelValue) void Promise.all([load(), loadOptions()])
})
</script>
<style scoped>
.library {
  display: grid;
  gap: 12px;
}
.toolbar,
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar {
  justify-content: space-between;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.search {
  width: 220px;
}
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
