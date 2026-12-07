const pad = (value: number): string => String(value).padStart(2, '0')

/**
 * 统一的时间展示：ISO / 毫秒时间戳 / Date / 已经是人读字符串。
 *
 * 独立库不能依赖宿主 `@zjarlin/ui-foundation/time/format-time`，否则「一个 npm 依赖」
 * 会变回「先装宿主全家桶」。解析失败时原样返回，避免把后端已经格式化好的时间再显示成
 * `Invalid Date`。
 */
export function formatDateTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-'
  const date = value instanceof Date ? value : new Date(value as string | number)
  if (Number.isNaN(date.getTime())) return String(value)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 排序用时间戳；解析失败落到 0，保证 `undefined` 不会把整页排序打乱。 */
export function timeValue(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const date = value instanceof Date ? value : new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
}
