import { reactive, watch } from 'vue'
import { canvasIdentity, canvasIdentityRevision } from '../host/identity'
import { canvasProjectContext } from '../host/project-context'
import type { CanvasViewStore, ScadaEndpoint, ScadaProjectState } from './view-store'
import { configureScadaViewStore, injectedScadaViewStore } from './view-store'

// 画面存储协议与类型都收敛在 view-store.ts；这里继续导出，保持既有引用不变。
export type {
  CanvasViewStore,
  ScadaEndpoint,
  ScadaImportBinding,
  ScadaImportBindingView,
  ScadaImportConflict,
  ScadaImportItem,
  ScadaImportModule,
  ScadaImportSource,
  ScadaImportState,
  ScadaProject,
  ScadaProjectState,
  ScadaResource,
  ScadaResourceInput,
  ScadaSessionIdentity,
  ScadaView,
  ScadaViewAction,
  ScadaViewState,
  ScadaViewTemplate,
  ScadaViewsInput,
  VariableReading
} from './view-store'

export const desktopState = reactive({
  connected: false,
  error: '',
  scadaEndpoint: null as ScadaEndpoint | null
})

type ScadaClient = CanvasViewStore
const webApi = '/iot-platform/scada'

async function webRequest<T>(
  endpoint: string,
  input?: unknown,
  method = 'POST'
): Promise<T> {
  const response = await fetch(webApi + endpoint, {
    method,
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      ...(canvasIdentity().accessToken
        ? { Authorization: `Bearer ${canvasIdentity().accessToken}` }
        : {}),
      'tenant-id': String(canvasIdentity().tenantId || '1'),
      'project-id': canvasProjectContext().id
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(150000)
  })
  const result = await response.json()
  if (!response.ok) {
    throw Object.assign(new Error(result.error || `SCADA HTTP ${response.status}`), {
      status: response.status
    })
  }
  return result
}

// 浏览器网关：没有桌面 IPC 时的默认实现（iot-platform Web 端）。
const gatewayClient: ScadaClient = {
  setSession: (identity) => webRequest('/session', undefined, identity ? 'POST' : 'DELETE'),
  async scadaProjects(input) {
    const state = await webRequest<ScadaProjectState>('/projects', input)
    state.endpoint = { ...state.endpoint, origin: location.origin, basePath: '/scada/screen/' }
    return state
  },
  scadaViews: (input) => webRequest('/views', input)
}

/** 画面存储解析顺序：宿主注入 → 桌面 IPC → 浏览器资产网关。 */
function resolveScadaClient(): ScadaClient {
  return injectedScadaViewStore() ?? window.iotPlatformDesktop ?? gatewayClient
}

export function configureScadaClient(store: CanvasViewStore | null): void {
  configureScadaViewStore(store)
}

// 每次调用时再解析，保证宿主在启动后才注入也不会被缓存的实现遮住。
export const scadaClient: ScadaClient = {
  setSession: (identity) => resolveScadaClient().setSession(identity),
  scadaProjects: (input) => resolveScadaClient().scadaProjects(input),
  scadaViews: (input) => resolveScadaClient().scadaViews(input)
}

let connection: Promise<void> | undefined
let connectionRevision = 0
let requested = Boolean(window.iotPlatformDesktop)

export function ensureScadaConnection(force = false, preserveEditor = false): Promise<void> {
  requested = true
  if (connection) return connection
  if (desktopState.connected && !force) return Promise.resolve()
  const current = ++connectionRevision
  if (!preserveEditor) desktopState.connected = false
  desktopState.error = ''
  if (!preserveEditor) desktopState.scadaEndpoint = null
  connection = (async () => {
    try {
      const { accessToken, tenantId } = canvasIdentity()
      const projectId = canvasProjectContext().id
      const identity =
        accessToken && projectId
          ? { accessToken, tenantId: String(tenantId || '1'), projectId }
          : null
      const result = await scadaClient.setSession(identity)
      if (current === connectionRevision) desktopState.connected = result.connected
    } catch (error) {
      if (current === connectionRevision) {
        // 重连失败交给当前操作显示，保持画布及本地草稿可导出。
        if (preserveEditor) throw error
        desktopState.error = error instanceof Error ? error.message : String(error)
      }
    } finally {
      if (current === connectionRevision) connection = undefined
    }
  })()
  return connection
}

export function connectDesktop() {
  watch(
    () => [canvasIdentityRevision().value, canvasProjectContext().id],
    async (value, previousValue) => {
      if (!requested) return
      if (canvasIdentity().accessToken && desktopState.connected && value[1] === previousValue?.[1]) {
        // 同一项目的令牌续期不卸载编辑器；失败由下一次保存或读取明确反馈。
        try {
          await ensureScadaConnection(true, true)
        } catch (error) {
          console.warn('画面会话续期失败', error)
        }
        return
      }
      const previous = connection
      connectionRevision++
      desktopState.connected = false
      desktopState.scadaEndpoint = null
      await previous
      connection = undefined
      await ensureScadaConnection(true)
    },
    { immediate: true }
  )
}
