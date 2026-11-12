export interface TrendPoint {
  id: string
  t: number
  v: number | null
  quality: string
  sampledAt: string
}

export interface TimeDomain {
  from: number
  to: number
}

export interface ValueDomain {
  min: number
  max: number
}

export interface TrendObservation {
  id?: string | number
  sampledAt: string
  sample: { key: string; value: unknown; quality?: string }
}

export interface TrendScale {
  domain: TimeDomain
  values: ValueDomain
  width: number
  height: number
  pad?: number
}

export interface TrendStatistics {
  count: number
  min: number | null
  max: number | null
  average: number | null
  last: { t: number; v: number; sampledAt: string } | null
}

export const SERIES_COLORS: string[]
export const LINE_STYLES: { value: string; label: string; dash: number[] }[]

export const TREND_PAD: number
export function numericValue(value: unknown): number | null
export function buildSeries(
  observations: readonly TrendObservation[],
  propertyKey: string
): TrendPoint[]
export function seriesKeys(observations: readonly TrendObservation[]): string[]
export function timeDomain(
  points: readonly TrendPoint[],
  requested?: Partial<TimeDomain>
): TimeDomain
export function valueDomain(points: readonly TrendPoint[], fallback?: ValueDomain): ValueDomain
export function downsample(points: readonly TrendPoint[], maxPoints: number): TrendPoint[]
export function scaleX(t: number, domain: TimeDomain, width: number, pad?: number): number
export function scaleY(v: number, domain: ValueDomain, height: number, pad?: number): number
export function linePath(points: readonly TrendPoint[], scale: TrendScale): string
export function cursorPoint(points: readonly TrendPoint[], t: number): TrendPoint | null
export function playbackTimeline(domain: TimeDomain, intervalMs: number): number[]
export function playbackInterval(speed: number): number
export function nextFrame(
  index: number,
  total: number,
  step?: number
): { index: number; ended: boolean }
export function formatTime(t: number, withSeconds?: boolean): string
export function statistics(points: readonly TrendPoint[]): TrendStatistics
export function toCsv(points: readonly TrendPoint[], propertyKey: string): string
export function seriesColor(index: number): string
export function buildSeriesMap(
  observations: readonly TrendObservation[],
  keys: readonly string[]
): Record<string, TrendPoint[]>
export function combinedValueDomain(
  seriesMap: Record<string, TrendPoint[]>,
  fallback?: ValueDomain
): ValueDomain
export function toWideCsv(
  observations: readonly TrendObservation[],
  keys: readonly string[]
): string
export function lineStyleDash(style: string): number[]
export function resolveValueDomain(
  auto: ValueDomain,
  manual?: Partial<ValueDomain> | null,
  fallback?: ValueDomain
): ValueDomain
export interface EngineeringRange {
  rangeMin?: number
  rangeMax?: number
}
export interface AlarmThreshold {
  key: 'hihi' | 'hi' | 'lo' | 'lolo'
  label: string
  value: number
}
/** 位号量程优先作为固定 y 轴；未配置量程时沿用自动量程。 */
export function resolveEngineeringDomain(
  auto: ValueDomain,
  engineering?: EngineeringRange | null
): ValueDomain
/** 告警限阈值线，只含已配置的有限数值限值，顺序为高高/高/低/低低。 */
export function alarmThresholds(alarm?: Partial<Record<'hihi' | 'hi' | 'lo' | 'lolo', unknown>> | null): AlarmThreshold[]

export interface PointVariable {
  code: string
  name: string
  engineering: { rangeMin?: number; rangeMax?: number } | null
  alarm: { hihi?: number; hi?: number; lo?: number; lolo?: number } | null
}

export function pointVariables(
  assets:
    | readonly { id: string; code: string; name: string; kind: string; content: Record<string, unknown> }[]
    | undefined
): Record<string, PointVariable>
export function pointVariable(
  index: Record<string, PointVariable>,
  deviceId: string | number,
  key: string
): PointVariable | null
export function pointAlarmLines(
  keys: readonly string[],
  index: Record<string, PointVariable>,
  deviceId: string | number
): { key: string; label: string; value: number; variable: string }[]
export function pointEngineeringDomain(
  keys: readonly string[],
  index: Record<string, PointVariable>,
  deviceId: string | number,
  auto: ValueDomain
): ValueDomain
