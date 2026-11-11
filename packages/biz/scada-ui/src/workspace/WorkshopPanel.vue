<script setup lang="ts">
import { ref } from 'vue'
import ProjectSymbolLibrary from '../graphics/symbol-library/ProjectSymbolLibrary.vue'
import ApiLibraryPanel from '../graphics/api-library/ApiLibraryPanel.vue'
import { scadaClient, type ScadaResource } from './desktop'
import type { WorkshopTab } from './useProjectWorkspace'

// 「工作台」正文：图元工坊与接口库的页签切换已经上移到宿主顶栏与侧栏入口，
// 这里只按当前页签展示对应实现，不再自己画一条页签栏（同一动作只留一个可见入口）。
// 取数与保存回写仍由本容器统一持有，两个页签共用同一份项目资产。
const props = defineProps<{
  projectId: string
  tab: WorkshopTab
  disabled?: boolean
  symbolLibrary?: boolean
  apiLibrary?: boolean
}>()
const emit = defineEmits<{
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

const assets = ref<ScadaResource[]>([])
const loaded = ref(false)
// 两个页签都保持挂载、只切换可见性：切回来时未保存草稿与对话框状态仍在。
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
    <template v-else>
      <div v-show="tab === 'symbols'" class="workshop-panel__body">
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
      <div v-show="tab === 'apis'" class="workshop-panel__body">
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
    </template>
  </section>
</template>

<style scoped>
.workshop-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.workshop-panel__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
