/**
 * 告警记录页的时间口径。
 *
 * 契约 CRUD 把 `timestamp without time zone` 按 **UTC 墙钟原文**交回
 * （`grm-db` 的会话时区钉在 UTC，投影又做了 `cast(列 as text)`），例如
 * `2026-12-09 08:50:51`。公共 `formatTime()` 内部是 `new Date(值)`：
 * 裸墙钟字符串会按**浏览器本地时区**解释，东八区于是原样显示 08:50，
 * 比用户实际触发时刻少 8 小时。
 *
 * 这里只做两件窄事：
 * - 显示：把没有时区标签的墙钟补成 UTC 绝对时刻，交给 `formatTime()` 转本地；
 *   已经带 `Z` / 偏移的 ISO 文本（生命周期详情）保持不动。
 * - 查询：日期选择器给的是本地墙钟，转成 UTC 墙钟后再发给后端，
 *   与库里 `alarm_time` 的存储口径对齐。
 *
 * 不改公共时间工具，也不改后端契约出口：JVM/TS 的 API 文本形状必须一致，
 * 时区换算属于展示层。
 */

const BARE_WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?)$/

/** API 的 UTC 墙钟文本 → `Date` 能正确识别的 UTC 绝对时刻。 */
export function asUtcInstant(value?: string | null): string {
  if (value === null || value === undefined) return ''
  const text = String(value).trim()
  if (text.length === 0) return ''
  const match = BARE_WALL_CLOCK.exec(text)
  return match === null ? text : `${match[1]}T${match[2]}Z`
}

/** 日期选择器的本地墙钟 → 写入/查询用的 UTC 墙钟（无时区标签）。 */
export function asUtcWallClock(value?: string | null): string {
  if (value === null || value === undefined) return ''
  const text = String(value).trim()
  if (text.length === 0) return ''
  const match = BARE_WALL_CLOCK.exec(text)
  if (match === null) return text
  const instant = new Date(`${match[1]}T${match[2]}`)
  if (Number.isNaN(instant.getTime())) return text
  const pad = (part: number, width = 2) => String(part).padStart(width, '0')
  return `${instant.getUTCFullYear()}-${pad(instant.getUTCMonth() + 1)}-${pad(instant.getUTCDate())} `
    + `${pad(instant.getUTCHours())}:${pad(instant.getUTCMinutes())}:${pad(instant.getUTCSeconds())}`
}
