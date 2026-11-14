<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import GlobalSymbolLibrary from '../graphics/symbol-library/GlobalSymbolLibrary.vue'
import { mergeGlobalSymbols } from '../graphics/symbol-library/global-symbols'
import { ApiLibraryPanel, type ApiLibraryPorts } from '@zjarlin/online-openapi-ui'
import { saveScadaAsset, archiveScadaAsset } from '../api/scadaApi'
import { invokeProjectApi } from '../project-assets/api-polling'
import request from '../host/request'
import { canvasIdentity, canvasIdentityRevision } from '../host/identity'
import { scadaClient, type ScadaResource } from './desktop'
import type { WorkshopTab } from './useProjectWorkspace'

// 「工作台」正文：图元工坊与接口库的页签切换已经上移到宿主顶栏，
// 这里只按当前页签展示对应实现，不再自己画一条页签栏（同一动作只留一个可见入口）。
// 图元从全局目录取数；接口仍从租户读取，回写时只替换各自负责的资产分区。
const props = defineProps<{
  tab: WorkshopTab
  disabled?: boolean
  symbolLibrary?: boolean
  apiLibrary?: boolean
}>()
const emit = defineEmits<{
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

/** 接口库草稿的上下文：租户切换（登录/切换租户）时自动关闭对话框并清空草稿。 */
const contextId = computed(() => {
  void canvasIdentityRevision().value
  const tenantId = canvasIdentity().tenantId
  return tenantId == null ? '' : String(tenantId)
})

/** 接口库端口：租户资产库的保存/删除 + 后端 HTTP_REQUEST 动作 + 宿主的 AI 整理。 */
const apiPorts: ApiLibraryPorts = {
  invoke: ({ code, variables }) => invokeProjectApi(code, variables),
  save: (write) => saveScadaAsset(write).then((state) => state.assets ?? []),
  archive: (input) => archiveScadaAsset(input).then((state) => state.assets ?? []),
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

/** 接口库回写的资产清单与租户资产同一形状；这里只做类型收敛，不复制一份结构。 */
function setAssets(
  next: {
    id: string
    code: string
    name: string
    kind: string
    revision: string
    content: Record<string, unknown>
  }[]
) {
  assets.value = mergeGlobalSymbols(next as ScadaResource[], assets.value.filter((asset) => asset.kind === 'SYMBOL'))
}
const loaded = ref(false)
// 两个页签都保持挂载、只切换可见性：切回来时未保存草稿与对话框状态仍在。
const loading = ref(false)
const error = ref('')
const busy = ref(0)
// 两个页签各自有未保存状态：只要任一侧脏就算脏，单独关掉一个对话框不能清掉另一侧。
const dirty = ref<Record<WorkshopTab, boolean>>({
  symbols: false,
  apis: false
})

function setDirty(tab: WorkshopTab, value: boolean) {
  if (dirty.value[tab] === value) return
  dirty.value = { ...dirty.value, [tab]: value }
  emit('dirty', dirty.value.symbols || dirty.value.apis)
}

function onSaving(value: boolean) {
  busy.value = Math.max(0, busy.value + (value ? 1 : -1))
  emit('saving', busy.value > 0)
}

let requestId = 0
async function load() {
  if (props.apiLibrary === false || props.tab !== 'apis') return
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const state = await scadaClient.scadaViews({ action: 'assets' })
    if (current !== requestId) return
    setAssets(state.assets ?? [])
    loaded.value = true
  } catch (cause) {
    if (current === requestId) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(canvasIdentityRevision(), () => {
  requestId++
  assets.value = []
  loaded.value = false
  loading.value = false
  error.value = ''
  dirty.value = { symbols: false, apis: false }
  busy.value = 0
  emit('dirty', false)
  emit('saving', false)
  void load()
}, { flush: 'sync' })
watch(() => props.tab, () => { if (!loaded.value) void load() }, { immediate: true })
onBeforeUnmount(() => { requestId++ })
</script>

<template>
  <section class="workshop-panel">
    <div v-show="tab === 'symbols'" class="workshop-panel__body">
      <ElAlert v-if="symbolLibrary === false" type="info" :closable="false" title="当前宿主未提供共享图库。" />
      <GlobalSymbolLibrary
        v-else
        :assets="assets"
        :disabled="disabled"
        @assets="assets = $event"
        @dirty="setDirty('symbols', $event)"
        @saving="onSaving"
      />
    </div>
    <div v-show="tab === 'apis'" class="workshop-panel__body" :aria-busy="loading">
      <ElAlert v-if="apiLibrary === false || error" type="error" :closable="false" :title="error || '当前宿主没有提供租户资产库，接口库不可用。'">
        <ElButton :disabled="loading" @click="load">重试</ElButton>
      </ElAlert>
      <ApiLibraryPanel
        v-else-if="loaded"
        :context-id="contextId"
        :assets="assets"
        :ports="apiPorts"
        :disabled="disabled || loading"
        @assets="setAssets"
        @dirty="setDirty('apis', $event)"
        @saving="onSaving"
      />
    </div>
  </section>
</template>

<style scoped>
.workshop-panel {
  flex: 1;
  min-width: 0;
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
