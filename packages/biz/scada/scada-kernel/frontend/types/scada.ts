import type { CanvasEventType } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export type ScadaValueSourceKind = 'VARIABLE' | 'DEVICE_PROPERTY' | 'EXPRESSION'

export interface ScadaValueSource {
    kind: ScadaValueSourceKind
    projectKey?: string | null
    variableKey?: string | null
    deviceId?: string | null
    propertyKey?: string | null
    expression?: string | null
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
    /** HTTP_REQUEST：接口资产标识；与 target 二选一。 */
    apiKey?: string | null
}

export type ScadaEventType = CanvasEventType
