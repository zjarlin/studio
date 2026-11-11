<script setup lang="ts">
import { ref } from 'vue'
import ProjectSymbolLibrary from '../graphics/symbol-library/ProjectSymbolLibrary.vue'
import ApiLibraryPanel from '../graphics/api-library/ApiLibraryPanel.vue'
import { scadaClient, type ScadaResource } from './desktop'
import type { WorkshopTab } from './useProjectWorkspace'

// 「工作台」是图元工坊与接口库的唯一入口：取数与保存回写由本容器负责，
// 两个页签复用各自已有实现，不复制列表。页签切换只改 URL 参数，
// 组件不重建，编辑中的对话框与草稿因此保留。
const props = defineProps<{
  projectId: string
  tab: WorkshopTab
  disabled?: boolean
  symbolLibrary?: boolean
  apiLibrary?: boolean
}>()
const emit = defineEmits<{
  'update:tab': [value: WorkshopTab]
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

const assets = ref<ScadaResource[]>([])
const loaded = ref(false)
// 页签内容由 ElTabPane 首次打开后保留（切回不重挂），未保存草稿因此不会丢；
// 取数与保存回写仍由本容器统一持有，两个页签共用同一份项目资产。
const loading = ref(false)
const error = ref('')
const busy = ref(0)
// 两个页签各自有未保存状态：只要任一侧脏就算脏，单独关掉一个对话框不能清掉另一侧。
const dirty = ref<Record<WorkshopTab, boolean>>({ symbols: false, apis: false })

function setDirty(tab: WorkshopTab, value: boolean) {
  if (dirty.value[tab] === value) return
  dirty.value = { ...dirty.value, [tab]: value }
  emit('dirty', dirty.value.symbols || dirty.value.apis)
}

function onSaving(value: boolean) {
  busy.value = Math.max(0, busy.value + (value ? 1 : -1))
  emit('saving', busy.value > 0)
}

async function load() {
  const projectId = props.projectId
  if (!projectId) return
  loading.value = true
  error.value = ''
  try {
    const state = await scadaClient.scadaViews({ projectId, action: 'assets' })
    if (projectId !== props.projectId) return
    assets.value = state.assets ?? []
    loaded.value = true
  } catch (cause) {
    if (projectId === props.projectId) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (projectId === props.projectId) loading.value = false
  }
}

function changeTab(value: string | number) {
  const next: WorkshopTab = value === 'apis' ? 'apis' : 'symbols'
  if (props.disabled || next === props.tab) return
  emit('update:tab', next)
}

void load()
</script>

<template>
  <section class="workshop-panel" :aria-busy="loading">
    <ElAlert
      v-if="(symbolLibrary === false && apiLibrary === false) || error"
      type="error"
      :closable="false"
      :title="error || '当前宿主没有提供项目资产库，工作台不可用。'"
    >
      <ElButton :disabled="loading" @click="load">重试</ElButton>
    </ElAlert>
    <ElTabs
      v-else
      :model-value="tab"
      class="workshop-panel__tabs"
      @update:model-value="changeTab"
    >
      <ElTabPane label="图元工坊" name="symbols" lazy>
        <div class="workshop-panel__body">
          <ElAlert
            v-if="symbolLibrary === false"
            type="info"
            :closable="false"
            title="当前宿主没有提供项目图元资产库，图元工坊不可用。"
          />
          <ProjectSymbolLibrary
            v-else-if="loaded"
            variant="page"
            :project-id="projectId"
            :assets="assets"
            :disabled="disabled || loading"
            @assets="assets = $event"
            @dirty="setDirty('symbols', $event)"
            @saving="onSaving"
          />
        </div>
      </ElTabPane>
      <ElTabPane label="接口库" name="apis" lazy>
        <div class="workshop-panel__body">
          <ElAlert
            v-if="apiLibrary === false"
            type="info"
            :closable="false"
            title="当前宿主没有提供项目资产库，接口库不可用。"
          />
          <ApiLibraryPanel
            v-else-if="loaded"
            :project-id="projectId"
            :assets="assets"
            :disabled="disabled || loading"
            @assets="assets = $event"
            @dirty="setDirty('apis', $event)"
            @saving="onSaving"
          />
        </div>
      </ElTabPane>
    </ElTabs>
  </section>
</template>

<style scoped>
.workshop-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 12px 12px;
  overflow: hidden;
}
/* 页签头必须留在内容上方：Element Plus 2.9 的 .el-tabs--top 用 column-reverse
   （DOM 里内容在前、页签头在后），宿主 scoped 规则特异性更高，写 column 会把页签头排到内容下方。 */
.workshop-panel__tabs {
  display: flex;
  flex-direction: column-reverse;
  min-height: 0;
  height: 100%;
}
.workshop-panel__tabs :deep(.el-tabs__content) {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.workshop-panel__tabs :deep(.el-tab-pane) {
  height: 100%;
  min-height: 0;
}
.workshop-panel__body {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
