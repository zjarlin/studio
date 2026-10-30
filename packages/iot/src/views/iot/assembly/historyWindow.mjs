/**
 * 采集历史的时间窗口计算：把用户选择（预设或自定义）换算成查询用的 from/to。
 *
 * 后端 `/history-page` 接受 from/to，不传时默认最近 24 小时；界面原先固定 24 小时，
 * 导致更早的历史无法查看。这里集中处理，保证「刷新」与「翻页」用同一个窗口。
 */
export const HISTORY_PRESETS = [
  { value: '1h', label: '最近 1 小时', hours: 1 },
  { value: '6h', label: '最近 6 小时', hours: 6 },
  { value: '24h', label: '最近 24 小时', hours: 24 },
  { value: '7d', label: '最近 7 天', hours: 24 * 7 },
  { value: '30d', label: '最近 30 天', hours: 24 * 30 }
]

const HOUR_MILLIS = 3600_000

/**
 * 解析时间窗口。返回 { from, to, error }：
 *  - preset 走预设小时数；
 *  - custom 走用户给的 [start, end]（毫秒时间戳或可被 Date 解析的值）。
 * 非法或反向区间返回 error，由调用方展示，不静默退回默认窗口。
 */
export function resolveHistoryWindow(preset, now, custom) {
  const end = custom && custom.end != null ? new Date(custom.end) : new Date(now)
  if (Number.isNaN(end.getTime())) {
    return { error: '结束时间不合法' }
  }
  if (preset !== 'custom') {
    const option = HISTORY_PRESETS.find((item) => item.value === preset)
    if (!option) {
      return { error: `未知的时间范围：${preset}` }
    }
    return { from: new Date(end.getTime() - option.hours * HOUR_MILLIS).toISOString(), to: end.toISOString() }
  }
  const start = custom && custom.start != null ? new Date(custom.start) : null
  if (!start || Number.isNaN(start.getTime())) {
    return { error: '请选择开始与结束时间' }
  }
  if (start.getTime() >= end.getTime()) {
    return { error: '开始时间必须早于结束时间' }
  }
  return { from: start.toISOString(), to: end.toISOString() }
}

/** 当前时间窗口的展示文案，避免只写死「最近 24 小时」。 */
export function describeHistoryWindow(preset, custom) {
  if (preset === 'custom') {
    const start = custom && custom.start != null ? new Date(custom.start) : null
    const end = custom && custom.end != null ? new Date(custom.end) : null
    if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return '自定义时间范围'
    }
    return `${start.toLocaleString()} ~ ${end.toLocaleString()}`
  }
  const option = HISTORY_PRESETS.find((item) => item.value === preset)
  return option ? option.label : '未知时间范围'
}
