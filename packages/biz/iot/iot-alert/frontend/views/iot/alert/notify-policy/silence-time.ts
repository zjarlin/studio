/**
 * 静默窗口时间口径。
 *
 * 静默窗口的 `startsAt/endsAt` 是**真正的绝对时刻**：日期选择器以
 * `YYYY-MM-DDTHH:mm:ssZ` 上送带偏移的 ISO 文本，后端 `instantMillisOrNull()`
 * 只收带 `Z` / 偏移的值并原样落库，读侧 `timeText()` 用 `toISOString()`
 * 交回带 `Z` 的 UTC 文本（如 `2026-11-19T00:00:00.000Z`）。
 *
 * 这与告警页 `record/alarm-time.ts` 的裸墙钟**不是一种口径**：那边契约交的是
 * UTC 墙钟、必须先补 `Z` 才能交给 `new Date()`；这里 `new Date()` 本身就能
 * 正确解析，只需 `formatTime()` 转成本地时区显示。
 *
 * 页面此前直接 `prop` 输出原始 ISO 串，把 UTC 文本当成业务时间展示，既难读
 * 又与用户填写时看到的本地时间对不上。只改展示层，API 文本形状保持不变。
 */
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'

export function silenceTimeText(value?: string | null): string {
  if (value === null || value === undefined) return ''
  const text = String(value).trim()
  // 公共 formatTime 的 YYYY/DD 大小写 token 已修好（见 ui-foundation format-time），
  // 直接用默认格式即可；这里仍显式传串只为与告警记录页保持同一读法。
  return text.length === 0 ? '' : formatTime(text, 'yyyy-MM-dd HH:mm:ss')
}
