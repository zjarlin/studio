export interface ChartStyle {
  palette: readonly string[]
  text: string
  value: string
  grid: string
  track: string
  alarm: string
}
export interface ChartPoint {
  x: number
  y: number
}
export interface NamedSeries {
  label?: string
  color?: string
  points?: ChartPoint[]
  value?: number
}
export interface ChartSlices {
  label?: string
  value?: number
  color?: string
}
export interface ChartAxes {
  label?: string
  value?: number
}
export interface ChartResult {
  viewBox: string
  markup: string
}
export declare const CHART_STYLE: ChartStyle
export declare function seriesColor(index: number, style?: ChartStyle): string
export declare function formatValue(value: unknown, decimals?: number): string
export declare function normalizePoints(points: unknown[], maximum?: number): ChartPoint[]
export declare function lineChart(options?: {
  series?: NamedSeries[]
  style?: ChartStyle
  ticks?: number
}): ChartResult
export declare function barChart(options?: { series?: NamedSeries[]; style?: ChartStyle }): ChartResult
export declare function pieChart(options?: { slices?: ChartSlices[]; style?: ChartStyle; donut?: number }): ChartResult
export declare function gaugeChart(options?: {
  value?: unknown
  min?: number
  max?: number
  label?: string
  unit?: string
  decimals?: number
  style?: ChartStyle
}): ChartResult
export declare function radarChart(options?: { axes?: ChartAxes[]; style?: ChartStyle }): ChartResult
export declare function emptyMarkup(width: number, height: number, style?: ChartStyle): string
export declare function chartMarkup(kind: string, options?: Record<string, unknown>): ChartResult
