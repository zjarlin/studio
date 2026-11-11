// 画面存储端口：画布页面只依赖这一组操作，不关心宿主把画面存在哪里。
//
// - 桌面端 / 浏览器资产网关通过 `window.iotPlatformDesktop` 提供实现；
// - 纯浏览器宿主（没有 sidecar）注入 `createAssetViewStore()`，直接读写
//   `/iot/scada-asset/*`；
// - 其他宿主（例如 Rust 后端）只要实现同一组方法，就能复用同一套页面。
import type { DrawingScene } from '../graphics/scene.mjs'
import type { ScadaResource, VariableReading } from '../runtime/assets.mjs'
export type { ScadaResource, VariableReading }

export type ScadaResourceInput = Omit<ScadaResource, 'id' | 'revision'> & {
  id?: string
  expectedRevision: string
}

export interface ScadaEndpoint {
  id: 'screen'
  origin: string
  route: string
  basePath?: string
}

export interface ScadaProject {
  id: string
  name: string
}

export interface ScadaProjectState {
  activeId: string
  projects: ScadaProject[]
  endpoint: ScadaEndpoint
}

export interface ScadaView {
  assetId?: string
  id: string
  name: string
  width: number
  height: number
  editor: 'drawing' | 'dashboard' | 'unsupported'
  revision: string
}

export interface ScadaViewTemplate {
  name: string
  source?: string
  editor: ScadaView['editor']
}

export interface ScadaViewState {
  assets?: ScadaResource[]
  values?: VariableReading[]
  errors?: string[]
  views: ScadaView[]
  startViewId?: string
  viewId?: string
  /** 工程内窗口模板（白皮书 §5.7.9 窗口复用）。 */
  templates?: ScadaViewTemplate[]
  document?: DrawingScene
  revision?: string
}

/** 可引入的组态模块（白皮书 §5.7.6 并行开发）。 */
export interface ScadaImportModule {
  id: string
  label: string
}

/** 引入冲突项：保留目标工程原值，只提示。 */
export interface ScadaImportConflict {
  module: string
  key: string
  name: string
  matched?: string
  reason: string
}

export interface ScadaImportSource {
  id: string
  name: string
  active?: boolean
}

export interface ScadaImportBinding {
  sourceDeviceId: string
  sourceKey: string
  deviceId: string
  key: string
}

export interface ScadaImportBindingView extends ScadaImportBinding {
  assets: string[]
}

export interface ScadaImportItem {
  id: string
  code: string
  name: string
  kind: 'SCREEN' | 'VARIABLE' | 'FUNCTION' | 'SCRIPT' | 'FLOW' | 'DASHBOARD' | 'SYMBOL' | 'CONTROL_LOGIC' | 'API'
  dependency: boolean
  action: 'CREATE' | 'REUSE'
  reusable: boolean
  targetId: string | null
}

export interface ScadaImportState extends ScadaViewState {
  /** list-import-sources：可选来源工程与模块目录。 */
  sources?: ScadaImportSource[]
  catalog?: ScadaImportModule[]
  /** preview-import / import：本次提交的模块 ID。 */
  modules?: string[]
  /** 每个模块实际引入的条目数。 */
  accepted?: Record<string, number>
  conflicts?: ScadaImportConflict[]
  items?: ScadaImportItem[]
  bindings?: ScadaImportBindingView[]
  sourceRevision?: string
  targetRevision?: string
  canImport?: boolean
}

export type ScadaViewAction =
  | 'list'
  | 'read-drawing'
  | 'save-drawing'
  | 'create'
  | 'rename'
  | 'duplicate'
  | 'delete'
  | 'startup'
  | 'list-templates'
  | 'save-template'
  | 'delete-template'
  | 'list-import-sources'
  | 'preview-import'
  | 'import'
  | 'assets'
  | 'save-asset'
  | 'delete-asset'
  | 'restore-screen'
  | 'runtime'

export interface ScadaViewsInput {
  projectId: string
  action: ScadaViewAction
  id?: string
  name?: string
  template?: string
  document?: DrawingScene
  expectedRevision?: string
  content?: Record<string, unknown>
  resource?: ScadaResourceInput
  /** 工程引入的来源工程与模块（白皮书 §5.7.6 并行开发）。 */
  sourceProjectId?: string
  modules?: string[]
  reuseIds?: string[]
  bindings?: ScadaImportBinding[]
  sourceRevision?: string
}

export interface ScadaSessionIdentity {
  accessToken: string
  tenantId: string
  projectId: string
}

/** 画面存储端口：桌面 IPC、浏览器网关与纯 HTTP 适配器实现同一份协议。 */
export interface CanvasViewStore {
  setSession(identity: ScadaSessionIdentity | null): Promise<{ connected: boolean }>
  scadaProjects(input: {
    action: 'list' | 'activate'
    id?: string
    name?: string
  }): Promise<ScadaProjectState>
  scadaViews(input: ScadaViewsInput): Promise<ScadaImportState>
}

declare global {
  interface Window {
    iotPlatformDesktop?: CanvasViewStore
  }
}

let injected: CanvasViewStore | null = null

/** 宿主通过 `createCanvasModule({ views })` 或直接调用它注入自己的画面存储。 */
export function configureScadaViewStore(store: CanvasViewStore | null): void {
  injected = store
}

export function injectedScadaViewStore(): CanvasViewStore | null {
  return injected
}
