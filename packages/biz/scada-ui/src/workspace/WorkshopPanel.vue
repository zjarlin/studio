<script setup lang="ts">
import { ref } from 'vue'
import ProjectSymbolLibrary from '../graphics/symbol-library/ProjectSymbolLibrary.vue'
import { ApiLibraryPanel, type ApiLibraryPorts } from '@zjarlin/online-openapi-ui'
import { saveScadaAsset, archiveScadaAsset } from '../api/scadaApi'
import { invokeProjectApi } from '../project-assets/api-polling'
import request from '../host/request'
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

/** 接口库端口：项目资产库的保存/删除 + 后端 HTTP_REQUEST 动作 + 宿主的 AI 整理。 */
const apiPorts: ApiLibraryPorts = {
  invoke: ({ code, variables }) => invokeProjectApi(props.projectId, code, variables),
  save: (write) => saveScadaAsset(props.projectId, write).then((state) => state.assets ?? []),
  archive: (input) => archiveScadaAsset(props.projectId, input).then((state) => state.assets ?? []),
  refineCurl: async (curl) => {
    const response = await request.post<Record<string, unknown>>({
      url: '/agent/structured-output',
      timeout: 180000,
      data: { agentCode: 'scadaApiCurl', input: { curl } }
    })
    return response
  }
}

const assets = ref<ScadaResource[]>([])

/** 接口库回写的资产清单与项目资产同一形状；这里只做类型收敛，不复制一份结构。 */
function setAssets(next: { id: string; code: string; name: string; kind: string; revision: string; content: Record<string, unknown> }[]) {
  assets.value = next as ScadaResource[]
}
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
          @assets="setAssets"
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
          :context-id="projectId"
          :assets="assets"
          :ports="apiPorts"
          :disabled="disabled || loading"
          reference-hint="画面事件与图元的接口取值"
          @assets="setAssets"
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
