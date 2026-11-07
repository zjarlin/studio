// 统计控件（白皮书 §5.7.1）的公开契约。

export const CHART_KINDS: { HISTOGRAM: string; PIE: string; GAUGE: string; RADAR: string }

export interface ChartStyle {
  palette: string[]
  background: string
  text: string
  grid: string
  gaugeTrack: string
  fontFamily: string
  fontSize: number
}

export const DEFAULT_STYLE: ChartStyle
export function resolveStyle(overrides?: Partial<ChartStyle>): ChartStyle

export function histogram(values: number[], options?: { bins?: number }): { min: number; max: number; width: number; bins: { from: number; to: number; count: number }[] }
export function pie(slices: { label: string; value: number }[], style?: ChartStyle): { label: string; value: number; ratio: number; percent: number; startAngle: number; endAngle: number; color: string }[]
export function gauge(options: { min?: number; max?: number; value?: number; thresholds?: number[] }, style?: ChartStyle): { min: number; max: number; value: number; clamped: boolean; ratio: number; angle: number; level: number; color: string }
export function radar(axes: { label: string; min?: number; max?: number; value?: number }[], options?: { radius?: number }): { radius: number; step: number; points: { label: string; ratio: number; angle: number; x: number; y: number }[] }
export function chartCatalog(): { kind: string; label: string; input: string; realtime: boolean }[]
export function render(kind: string, series: { key?: string; points?: { v: unknown }[] }, options?: Record<string, unknown>): { kind: string; data: unknown; style: ChartStyle }
