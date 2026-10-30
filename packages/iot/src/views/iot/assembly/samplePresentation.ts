/**
 * 采样值展示：数值统一按有效精度裁剪，避免 float32 在 JSON 里展开成
 * `10.050000190734863` 这类长尾小数挤爆列宽、掩盖真实精度。
 */
const MAX_DECIMALS = 6

export const formatSampleValue = (value: unknown): string => {
  if (value == null) {
    return '—'
  }
  if (typeof value === 'number') {
    return formatNumericValue(value)
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** 整数原样输出；小数按最多 6 位裁剪并去掉多余的 0，非有限数按字符串回退。 */
export function formatNumericValue(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value)
  }
  if (Number.isInteger(value)) {
    return String(value)
  }
  return String(Number(value.toFixed(MAX_DECIMALS)))
}

export function formatSampleTime(value: string | undefined, locale: string): string {
  if (!value) {
    return '—'
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return value
  }
  // 采样表与「最近刷新」都用带秒的 24 小时制，同一屏不能出现两种精度。
  return parsed.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
}
