export const fileSizeFormatter = (
  _row: unknown,
  _column: unknown,
  value: number | string | null | undefined
): string => {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '-'
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = bytes / 1024
  let unit = units[0]
  for (let index = 1; index < units.length && size >= 1024; index += 1) {
    size /= 1024
    unit = units[index]
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${unit}`
}

/** 复用页面包按 yyyy-MM-dd HH:mm:ss 等模式取时间文案（与日期格式化同源）。 */
export { formatDate as formatTime } from './formatTime'

/** 复用组件（上传、图片查看）生成唯一 DOM id 时使用。 */
export const generateUUID = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
