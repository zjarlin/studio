// 3D 内折线图（ReChart）命令与越限色带的公开契约。

export const RECHART_COMMANDS: {
  SET_LABELS: 0
  SET_SERIES: 1
  SET_DATA: 2
  SET_TITLE: 3
  SET_BG_COLOR: 4
  SET_REALTIME_DATA: 5
  SET_LINE_STYLE: 6
  SET_X_AXIS: 7
  SET_Y_AXIS: 8
  SET_LEGEND: 9
  SET_CHART_TYPE: 10
  SET_HORIZONTAL_BAR: 11
  SET_MULTI_Y: 12
  SET_PLUGINS: 13
  SET_ALL_OPTIONS: 14
  SET_SCALES: 15
}

export const RECHART_RESET_TYPE: number

export interface ChartType {
  code: string
  label: string
  module: string
}

export const CHART_TYPES: Record<string, ChartType>

export interface LimitConf {
  min: number | null
  minColor: string | null
  max: number | null
  maxColor: string | null
}

export interface LimitBand {
  from: number | null
  to: number | null
  color: string
}

export interface GradientStop {
  offset: number
  color: string
}

export function rechartCommandName(type: number): string | null
export function parseLimitConf(text: string | null | undefined): LimitConf
export function limitBands(limitConf: string | LimitConf, lineColor?: string): LimitBand[]
export function limitGradientStops(limitConf: string | LimitConf, domain: { min: number; max: number }, lineColor?: string, lineWidth?: number): GradientStop[]
export function normalizeRechartCommand(command: { type: number; [key: string]: unknown }): { type: number; command: string; [key: string]: unknown }
