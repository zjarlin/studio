<script lang="ts" setup>
import { ElMessage } from 'element-plus'
import { getScreen, getVariables, runFlow, writeVariable } from '../../../api/scadaApi'
import type { JsonValue, ScadaAction, ScadaRealtimeMessage, ScadaScreen } from '../../../types/scada'
import SvgCanvasRuntime from '../../../components/SvgCanvasRuntime.vue'

defineOptions({ name: 'ScadaRuntimeIndex' })

const route = useRoute()
const { push } = useRouter()
const projectKey = computed(() => String(route.query.projectKey || ''))
const screenKey = computed(() => String(route.query.screenKey || ''))
const screen = ref<ScadaScreen | null>(null)
const values = ref<Record<string, JsonValue>>({})
let socket: WebSocket | null = null

const load = async () => {
  if (!projectKey.value || !screenKey.value) return
  const [screenData, variables] = await Promise.all([
    getScreen(screenKey.value),
    getVariables(projectKey.value)
  ])
  screen.value = screenData
  const next: Record<string, JsonValue> = {}
  variables.forEach((variable) => {
    next[variable.variableKey] = variable.value ?? null
  })
  values.value = next
}

const connect = () => {
  if (!projectKey.value) return
  const apiBase = import.meta.env.VITE_API_URL || '/admin-api'
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const url = `${protocol}//${window.location.host}${apiBase}/scada/ws?projectKey=${encodeURIComponent(projectKey.value)}`
  socket = new WebSocket(url)
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data) as ScadaRealtimeMessage
    if (message.type === 'variable' && message.variableKey) {
      values.value = { ...values.value, [message.variableKey]: message.value ?? null }
    }
  }
}

const executeActions = async (actions: ScadaAction[]) => {
  for (const action of actions) {
    if (action.type === 'SET_VARIABLE' && action.target) {
      await writeVariable(projectKey.value, action.target, action.value ?? null)
    } else if (action.type === 'RUN_FLOW' && action.flowKey) {
      await runFlow(action.flowKey, values.value)
    } else if (action.type === 'OPEN_SCREEN' && action.screenKey) {
      push({ name: 'ScadaRuntimeIndex', query: { projectKey: projectKey.value, screenKey: action.screenKey } })
      return
    } else if (action.type === 'WRITE_DEVICE' && action.target) {
      ElMessage.warning('设备写入请放入流程节点执行')
    } else if (action.type === 'SHOW_MESSAGE') {
      ElMessage.info(action.message || '')
    }
  }
}

watch(() => [projectKey.value, screenKey.value], async () => {
  socket?.close()
  socket = null
  await load()
  connect()
})

onMounted(async () => {
  await load()
  connect()
})

onBeforeUnmount(() => socket?.close())
</script>

<template>
  <ContentWrap
    v-meta:id="'scada-runtime'"
    v-meta="{ page: true, name: '运行预览', path: '/scada/runtime', parent: '/scada', group: '组态', componentName: 'ScadaRuntimeIndex', hidden: true }">
    <div class="scada-runtime-page">
      <div class="scada-runtime-page__toolbar">
        <span>{{ screen?.name || '运行画面' }}</span>
        <el-tag :type="socket?.readyState === WebSocket.OPEN ? 'success' : 'info'">
          {{ socket?.readyState === WebSocket.OPEN ? '实时已连接' : '未连接' }}
        </el-tag>
      </div>
      <div v-if="screen" class="scada-runtime-page__canvas">
        <SvgCanvasRuntime
          :document="screen.document"
          :width="screen.width"
          :height="screen.height"
          :background="screen.background"
          :values="values"
          @action="executeActions"
        />
      </div>
      <el-empty v-else description="画面不存在" />
    </div>
  </ContentWrap>
</template>

<style scoped>
.scada-runtime-page {
  height: calc(100vh - 190px);
  display: flex;
  flex-direction: column;
}

.scada-runtime-page__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.scada-runtime-page__canvas {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}
</style>
