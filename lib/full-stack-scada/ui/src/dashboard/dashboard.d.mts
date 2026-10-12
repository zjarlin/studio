import type { DrawingBinding } from '../graphics/scene.mjs'

export declare const DASHBOARD_VERSION: 1
export declare const DEFAULT_CANVAS: Readonly<{
  width: number
  height: number
  background: string
  grid: number
}>
export type DashboardWidgetType = 'SYMBOL' | 'SCREEN_REF' | 'CHART' | 'METRIC' | 'TEXT' | 'CLOCK'
export type DashboardChartKind = 'LINE' | 'BAR' | 'PIE' | 'GAUGE' | 'RADAR'
export type DashboardRange = 'last-15m' | 'last-1h' | 'last-8h' | 'last-24h'
export type DashboardAlignment = 'left' | 'center' | 'right'
export declare const WIDGET_TYPES: readonly DashboardWidgetType[]
export declare const CHART_KINDS: readonly DashboardChartKind[]
export declare const RANGES: readonly DashboardRange[]
export declare const ALIGNMENTS: readonly DashboardAlignment[]
export declare const MAX_WIDGETS: 300
export declare const MAX_SOURCES: 8
export declare const MAX_TEXT: 4000

export interface DashboardSource {
  variableId: string
  label?: string
}
/** 组件矩形：画布内的 [x, y, width, height]。 */
export type DashboardRect = [number, number, number, number]

export interface DashboardWidget {
  id: string
  type: DashboardWidgetType
  rect: DashboardRect
  label?: string
  symbol?: string
  viewId?: string
  chart?: DashboardChartKind
  range?: DashboardRange
  sources?: DashboardSource[]
  text?: string
  size?: number
  align?: DashboardAlignment
  format?: 'time' | 'datetime'
  /** 与组态画面共用同一绑定协议。 */
  binding?: DrawingBinding
}

export interface DashboardCanvas {
  width: number
  height: number
  grid: number
  background: string
}

export interface DashboardDocument {
  version: 1
  title: string
  canvas: DashboardCanvas
  widgets: DashboardWidget[]
}

export declare class DashboardError extends Error {
  code: string
  constructor(code: string, message: string)
}
export declare function validateDashboard(value: unknown): DashboardDocument
export declare function emptyDashboard(options?: Partial<DashboardDocument>): DashboardDocument
export declare function createWidget(
  type: DashboardWidgetType,
  patch?: Partial<DashboardWidget>
): DashboardWidget
export declare function snapValue(value: number, grid: number): number
export declare function snapRect(rect: DashboardRect, grid: number): DashboardRect
export declare type DashboardCommand =
  | { op: 'canvas'; patch: Partial<DashboardCanvas>; title?: string }
  | { op: 'add'; widget: Partial<DashboardWidget> }
  | { op: 'update'; id: string; patch: Partial<DashboardWidget> }
  | { op: 'rect'; id: string; rect: DashboardRect }
  | { op: 'remove'; id: string }
  | { op: 'order'; id: string; action: 'front' | 'back' | 'forward' | 'backward' }
export declare function applyDashboardCommands(
  dashboard: DashboardDocument,
  commands: DashboardCommand[]
): DashboardDocument
export declare function dashboardVariableIds(dashboard: DashboardDocument): string[]
export declare function dashboardScreenIds(dashboard: DashboardDocument): string[]
export declare function dashboardDeviceIds(dashboard: DashboardDocument): string[]
export declare interface DashboardTemplate {
  id: string
  name: string
  description: string
  dashboard: () => DashboardDocument
}
export declare function dashboardTemplates(): DashboardTemplate[]
