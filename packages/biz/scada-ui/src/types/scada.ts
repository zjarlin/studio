import type { CanvasEventType } from '../../../../common/canvas-kernel/src/events/event-map.d.mts'

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export interface ScadaProject {
  projectKey: string
  revision: number
  name: string
  description: string
  settings: JsonValue
  createdAt: string
  updatedAt: string
}

export interface ScadaProjectListItem {
  projectKey: string
  revision: number
  name: string
  description: string
  updatedAt: string
}

export type ScadaValueSourceKind = 'VARIABLE' | 'DEVICE_PROPERTY' | 'EXPRESSION'

export interface ScadaValueSource {
  kind: ScadaValueSourceKind
  projectKey?: string | null
  variableKey?: string | null
  deviceId?: string | null
  propertyKey?: string | null
  expression?: string | null
}

export interface ScadaDataBinding {
  source: ScadaValueSource
  target: string
  expression?: string | null
  format?: string | null
  fallback?: JsonValue
}

export interface ScadaStyleBinding {
  property: string
  source: ScadaValueSource
  mapping: Record<string, string>
  fallback?: string | null
}

// 与 graphics/events.mjs 的 SCADA_ACTION_TYPES 保持一致：事件绑定校验接受的动作
// 必须同时能在这里声明，否则图形编辑器与运行时协议会出现两份动作集合。
export type ScadaActionType =
  | 'WRITE_DEVICE'
  | 'SET_VARIABLE'
  | 'SET_STATE'
  | 'RUN_FLOW'
  | 'RUN_SCRIPT'
  | 'OPEN_SCREEN'
  | 'SHOW_MESSAGE'
  | 'SHOW_DIALOG'
  | 'HTTP_REQUEST'
  | 'DELAY'

export interface ScadaAction {
  type: ScadaActionType
  target?: string | null
  source?: ScadaValueSource | null
  value?: JsonValue
  expression?: string | null
  flowKey?: string | null
  scriptCode?: string | null
  title?: string | null
  screenKey?: string | null
  message?: string | null
  delayMillis?: number | null
  /** SET_STATE：画面级状态键（控制其他图元显示/隐藏、弹窗开关）。 */
  stateKey?: string | null
  /** SET_STATE：set 赋值，toggle 取反。 */
  operator?: 'set' | 'toggle' | null
  /** HTTP_REQUEST：项目接口资产标识；与 target 二选一。 */
  apiKey?: string | null
}

export type ScadaEventType = CanvasEventType

export interface ScadaEventBinding {
  event: ScadaEventType
  actions: ScadaAction[]
}

export interface ScadaSvgElement {
  elementId: string
  name: string
  svg: string
  dataBindings: ScadaDataBinding[]
  eventBindings: ScadaEventBinding[]
  styleBindings: ScadaStyleBinding[]
}

export interface ScadaVariableDefinition {
  variableKey: string
  name: string
  type: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'JSON'
  initialValue?: JsonValue
  persist: boolean
}

export interface ScadaScreenDocument {
  viewBox?: string | null
  rootSvg: string
  elements: ScadaSvgElement[]
  variables: ScadaVariableDefinition[]
}

export interface ScadaScreen {
  screenKey: string
  projectKey: string
  revision: number
  name: string
  width: number
  height: number
  background: string
  document: ScadaScreenDocument
  createdAt: string
  updatedAt: string
}

export interface ScadaScreenListItem {
  screenKey: string
  projectKey: string
  revision: number
  name: string
  width: number
  height: number
  updatedAt: string
}

export type ScadaFlowNodeType =
  | 'INJECT'
  | 'INTERVAL'
  | 'CONDITION'
  | 'FUNCTION'
  | 'DEVICE_READ'
  | 'DEVICE_WRITE'
  | 'DELAY'
  | 'LOG'
  | 'WS_OUT'
  | 'SCREEN_ACTION'

export interface ScadaFlowNode {
  nodeId: string
  type: ScadaFlowNodeType
  name: string
  positionX: number
  positionY: number
  config?: Record<string, JsonValue>
}

export interface ScadaFlowConnection {
  connectionId: string
  fromNodeId: string
  fromPort: string
  toNodeId: string
  toPort: string
}

export interface ScadaFlowDocument {
  nodes: ScadaFlowNode[]
  connections: ScadaFlowConnection[]
  variables: ScadaVariableDefinition[]
}

export interface ScadaFlow {
  flowKey: string
  projectKey: string
  revision: number
  name: string
  enabled: boolean
  document: ScadaFlowDocument
  createdAt: string
  updatedAt: string
}

export interface ScadaFlowListItem {
  flowKey: string
  projectKey: string
  revision: number
  name: string
  enabled: boolean
  nodeCount: number
  updatedAt: string
}

export interface ScadaVariable {
  projectKey: string
  variableKey: string
  value?: JsonValue
  quality: string
  updatedAt: string
}

export interface ScadaRunLog {
  id: number
  projectKey: string
  flowKey?: string | null
  nodeId?: string | null
  level: string
  message: string
  payload?: JsonValue
  createdAt: string
}

export interface PageResult<T> {
  rows: T[]
  totalRowCount: number
  totalPageCount: number
}

export interface ScadaRealtimeMessage {
  type: string
  projectKey: string
  variableKey?: string | null
  value?: JsonValue
  quality?: string | null
  timestamp: number
}
