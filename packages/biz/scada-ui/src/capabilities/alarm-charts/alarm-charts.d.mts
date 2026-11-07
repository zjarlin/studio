export interface MetricStatRow {
  metricCode: string
  metricName?: string | null
  total: number | string
}

export interface LevelRow {
  level?: string | null
}

export interface AlarmBucket {
  bucketAt: number | string
  count: number | string
}

export function metricBarOptions(
  rows: readonly MetricStatRow[],
  palette?: readonly string[]
): Record<string, unknown>
export function levelPieOptions(
  rows: readonly LevelRow[],
  labelOf?: (level: string) => string,
  palette?: readonly string[]
): Record<string, unknown>
export function trendLineOptions(
  buckets: readonly AlarmBucket[],
  formatAt?: (ms: number) => string
): Record<string, unknown>
