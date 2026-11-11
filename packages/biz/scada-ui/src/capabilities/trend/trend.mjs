// 趋势与历史回放的纯计算逻辑：只处理数值与时间，不接触 DOM 或后端。
// 记录品质与来源时间，供上层决定断点、游标读数和回放推进。

export const TREND_PAD = 8

// 只有有限数值、布尔点与纯数字字符串可以进入趋势；其余（文本、对象）视为不可绘制。
export function numericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const text = value.trim()
    if (text === '') return null
    const parsed = Number(text)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

// 从历史观测中取出某属性的可绘制序列，按时间升序。
export function buildSeries(observations, propertyKey) {
  const points = []
  for (const item of observations ?? []) {
    const sample = item?.sample
    if (!sample || sample.key !== propertyKey) continue
    const t = Date.parse(item.sampledAt)
    if (!Number.isFinite(t)) continue
    points.push({
      id: String(item.id ?? ''),
      t,
      v: numericValue(sample.value),
      quality: String(sample.quality ?? ''),
      sampledAt: item.sampledAt
    })
  }
  points.sort((left, right) => left.t - right.t)
  return points
}

// 观测里出现过的属性键，保持首次出现顺序，用于趋势属性下拉。
export function seriesKeys(observations) {
  const keys = []
  const seen = new Set()
  for (const item of observations ?? []) {
    const key = item?.sample?.key
    if (typeof key === 'string' && key && !seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
  }
  return keys
}

function normalize(domain) {
  if (domain.to > domain.from) return { ...domain }
  return { from: domain.from, to: domain.from + 1000 }
}

export function timeDomain(points, requested = {}) {
  const from = Number(requested.from)
  const to = Number(requested.to)
  if (Number.isFinite(from) && Number.isFinite(to) && from < to) return { from, to }
  if (!points?.length) {
    const end = Number.isFinite(to) ? to : Date.now()
    const start = Number.isFinite(from) ? from : end - 3600_000
    return normalize({ from: start, to: end })
  }
  return normalize({ from: points[0].t, to: points[points.length - 1].t })
}

export function valueDomain(points, fallback = { min: 0, max: 1 }) {
  let min = Infinity
  let max = -Infinity
  for (const point of points ?? []) {
    if (point.v === null) continue
    if (point.v < min) min = point.v
    if (point.v > max) max = point.v
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ...fallback }
  if (min === max) {
    // 常量序列给一个窄带：至少 ±1，大值按 5% 展开，避免曲线贴边或压成直线。
    const delta = Math.max(Math.abs(min) * 0.05, 1)
    return { min: min - delta, max: max + delta }
  }
  return { min, max }
}

// 按时间桶降采样，保留每个桶的首末与极值，避免长窗口丢尖峰。
export function downsample(points, maxPoints) {
  const limit = Math.max(2, Math.floor(maxPoints) || 2)
  if (!points || points.length <= limit) return [...(points ?? [])]
  const bucket = Math.ceil(points.length / Math.floor(limit / 2))
  const result = []
  for (let start = 0; start < points.length; start += bucket) {
    const slice = points.slice(start, start + bucket)
    const valued = slice.filter((point) => point.v !== null)
    if (!valued.length) {
      result.push(slice[0])
      continue
    }
    let min = valued[0]
    let max = valued[0]
    for (const point of valued) {
      if (point.v < min.v) min = point
      if (point.v > max.v) max = point
    }
    const ordered = min.t <= max.t ? [min, max] : [max, min]
    if (result[result.length - 1] !== ordered[0]) result.push(ordered[0])
    if (ordered[1] !== ordered[0]) result.push(ordered[1])
  }
  return result
}

export function scaleX(t, domain, width, pad = TREND_PAD) {
  const span = domain.to - domain.from || 1
  const inner = Math.max(width - pad * 2, 1)
  return pad + ((t - domain.from) / span) * inner
}

export function scaleY(v, domain, height, pad = TREND_PAD) {
  const span = domain.max - domain.min || 1
  const inner = Math.max(height - pad * 2, 1)
  return pad + (1 - (v - domain.min) / span) * inner
}

// 空值形成断点，分别生成多段折线，避免把缺口连成直线。
export function linePath(points, { domain, values, width, height, pad = TREND_PAD }) {
  const segments = []
  let current = []
  for (const point of points ?? []) {
    if (point.v === null) {
      if (current.length) {
        segments.push(current)
        current = []
      }
      continue
    }
    const x = scaleX(point.t, domain, width, pad).toFixed(2)
    const y = scaleY(point.v, values, height, pad).toFixed(2)
    current.push(`${x},${y}`)
  }
  if (current.length) segments.push(current)
  return segments.map((segment) => `M${segment.join('L')}`).join(' ')
}

// 游标读数：取时间上最近的一个观测，供趋势标尺与回放共用。
export function cursorPoint(points, t) {
  if (!points?.length) return null
  let best = null
  let bestDistance = Infinity
  for (const point of points) {
    const distance = Math.abs(point.t - t)
    if (distance < bestDistance) {
      bestDistance = distance
      best = point
    }
  }
  return best
}

// 回放时间轴：按周期步进覆盖整个窗口，并确保包含窗口末端。
export function playbackTimeline(domain, intervalMs) {
  const span = normalize(domain)
  const step = Math.max(1, Math.round(Number(intervalMs) || 1000))
  const times = []
  for (let t = span.from; t < span.to; t += step) times.push(t)
  if (!times.length || times[times.length - 1] !== span.to) times.push(span.to)
  return times
}

// 播放速度倍率换算成帧间隔，最小 50ms，避免空转。
export function playbackInterval(speed) {
  const base = 1000
  const rate = Number(speed)
  if (!Number.isFinite(rate) || rate <= 0) return base
  return Math.max(50, Math.round(base / rate))
}

// 推进回放帧并夹在有效区间内；到达末端后返回 ended 供界面停止播放。
export function nextFrame(index, total, step = 1) {
  if (total <= 0) return { index: 0, ended: true }
  const next = index + step
  if (next <= 0) return { index: 0, ended: false }
  if (next >= total - 1) return { index: total - 1, ended: true }
  return { index: next, ended: false }
}

// 多曲线配色：按顺序取用固定调色板，保证同一工程内颜色稳定、可辨识。
export const SERIES_COLORS = [
  '#409eff',
  '#67c23a',
  '#e6a23c',
  '#f56c6c',
  '#909399',
  '#9b59b6',
  '#1abc9c',
  '#e67e22'
]

export function seriesColor(index) {
  const i = Number(index)
  if (!Number.isFinite(i) || i < 0) return SERIES_COLORS[0]
  return SERIES_COLORS[i % SERIES_COLORS.length]
}

// 多属性序列：返回每个属性的可绘制点集，供多曲线叠加与图例使用。
export function buildSeriesMap(observations, keys) {
  const map = {}
  for (const key of keys ?? []) {
    map[key] = buildSeries(observations, key)
  }
  return map
}

// 跨多曲线共享的数值量程，保证不同属性可直接比较；空集合回退。
export function combinedValueDomain(seriesMap, fallback = { min: 0, max: 1 }) {
  let min = Infinity
  let max = -Infinity
  for (const points of Object.values(seriesMap ?? {})) {
    for (const point of points ?? []) {
      if (point.v === null) continue
      if (point.v < min) min = point.v
      if (point.v > max) max = point.v
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ...fallback }
  if (min === max) {
    const delta = Math.max(Math.abs(min) * 0.05, 1)
    return { min: min - delta, max: max + delta }
  }
  return { min, max }
}

// 线型：白皮书要求曲线线型可设；用 dash 数组表达，实线为空数组。
export const LINE_STYLES = [
  { value: 'solid', label: '实线', dash: [] },
  { value: 'dashed', label: '虚线', dash: [8, 4] },
  { value: 'dotted', label: '点线', dash: [2, 4] }
]

export function lineStyleDash(style) {
  const found = LINE_STYLES.find((item) => item.value === style)
  return found ? [...found.dash] : []
}

// 手动量程：仅当两端都是有限数且 min<max 时生效，否则沿用自动量程。
export function resolveValueDomain(auto, manual, fallback) {
  // 只接受真正的数值：null/undefined/空串都不算手动量程，避免 Number(null)=0 误判。
  const rawMin = manual?.min
  const rawMax = manual?.max
  const min = typeof rawMin === 'number' ? rawMin : Number.NaN
  const max = typeof rawMax === 'number' ? rawMax : Number.NaN
  if (Number.isFinite(min) && Number.isFinite(max) && min < max) {
    return { min, max }
  }
  // fallback 用于「位号量程优先、手动覆盖」：第三参存在时它是有效量程时的取值来源。
  return { ...(fallback ?? auto) }
}

/**
 * 设备点位 → 租户位号：位号用「设备 + 点位」引用采集点，趋势面板据此把工程属性与报警限
 * 贴回对应的曲线。只保留能落在点位上的位号，非设备来源的位号不参与设备趋势。
 */
export function pointVariables(assets) {
  const index = {}
  for (const asset of assets ?? []) {
    if (asset?.kind !== 'VARIABLE') continue
    const content = asset.content ?? {}
    if (content.source !== 'DEVICE') continue
    const deviceId = content.deviceId == null ? '' : String(content.deviceId)
    const key = content.key == null ? '' : String(content.key)
    if (!deviceId || !key) continue
    index[deviceId + '\u0000' + key] = {
      code: asset.code,
      name: asset.name,
      engineering: content.engineering ?? null,
      alarm: content.alarm ?? null
    }
  }
  return index
}

/** 取某个点位对应的位号；没有租户位号引用它时返回 null，此时曲线保持纯设备语义。 */
export function pointVariable(index, deviceId, key) {
  if (!index || !deviceId || !key) return null
  return index[String(deviceId) + '\u0000' + String(key)] ?? null
}

/**
 * 报警限阈值线：只对「选了位号、且位号配了报警限」的曲线画线，
 * 每条线标明来自哪个位号，避免把设备点位的原始值与位号量程混在一起。
 */
export function pointAlarmLines(keys, index, deviceId) {
  const lines = []
  for (const key of keys ?? []) {
    const variable = pointVariable(index, deviceId, key)
    lines.push(...alarmThresholds(variable?.alarm).map((limit) => ({ ...limit, key, variable: variable.code })))
  }
  return lines
}

/**
 * 位号量程作为固定 y 轴：仅当本次只有一条曲线、且该曲线绑定的位号声明了有效量程时生效。
 * 多条曲线叠加时各自量程不同，固定其中一条会误导比较，因此仍按数据自动缩放。
 */
export function pointEngineeringDomain(keys, index, deviceId, auto) {
  const list = keys ?? []
  if (list.length !== 1) return { ...auto }
  const variable = pointVariable(index, deviceId, list[0])
  return resolveEngineeringDomain(auto, variable?.engineering)
}

// 位号量程：上下限都是有限数且 min<max 时作为固定 y 轴，否则沿用自动量程。
export function resolveEngineeringDomain(auto, engineering) {
  const min = typeof engineering?.rangeMin === 'number' ? engineering.rangeMin : Number.NaN
  const max = typeof engineering?.rangeMax === 'number' ? engineering.rangeMax : Number.NaN
  if (Number.isFinite(min) && Number.isFinite(max) && min < max) {
    return { min, max }
  }
  return { ...auto }
}

// 报警限阈值线：只保留配置了且为有限数的限值，顺序与 RealSCADA 一致（高高/高/低/低低）。
export function alarmThresholds(alarm) {
  if (!alarm) return []
  return [
    { key: 'hihi', label: '高高限' },
    { key: 'hi', label: '高限' },
    { key: 'lo', label: '低限' },
    { key: 'lolo', label: '低低限' }
  ].flatMap(({ key, label }) => {
    const value = alarm[key]
    return typeof value === 'number' && Number.isFinite(value) ? [{ key, label, value }] : []
  })
}

// 窗口统计：趋势分析需要展示最小值、最大值、平均值与末值，空值不参与计算。
export function statistics(points) {
  let min = Infinity
  let max = -Infinity
  let sum = 0
  let count = 0
  let last = null
  for (const point of points ?? []) {
    if (point.v === null) continue
    if (point.v < min) min = point.v
    if (point.v > max) max = point.v
    sum += point.v
    count += 1
    last = point
  }
  if (!count) return { count: 0, min: null, max: null, average: null, last: null }
  return {
    count,
    min,
    max,
    average: sum / count,
    last: { t: last.t, v: last.v, sampledAt: last.sampledAt }
  }
}

// 趋势值导出为 CSV，保持时间与数值一一对应；固定表头便于第三方工具解析。
export function toCsv(points, propertyKey) {
  const header = ['sampledAt', 'epochMillis', propertyKey || 'value', 'quality']
  const rows = [header.join(',')]
  for (const point of points ?? []) {
    if (point.v === null) continue
    rows.push([csvCell(point.sampledAt), point.t, point.v, csvCell(point.quality)].join(','))
  }
  return rows.join('\n')
}

// 多曲线同时导出时按采样时刻对齐成宽表，缺测留空，便于外部工具直接绘图。
export function toWideCsv(observations, keys) {
  const cols = (keys ?? []).filter((key) => typeof key === 'string' && key)
  const rows = [['sampledAt', 'epochMillis', ...cols].join(',')]
  const groups = new Map()
  for (const item of observations ?? []) {
    const key = item?.sample?.key
    if (!cols.includes(key)) continue
    const t = Date.parse(item.sampledAt)
    if (!Number.isFinite(t)) continue
    const bucket = groups.get(item.sampledAt) ?? { t, cells: {} }
    bucket.cells[key] = numericValue(item.sample.value)
    groups.set(item.sampledAt, bucket)
  }
  const ordered = [...groups.entries()].sort((left, right) => left[1].t - right[1].t)
  for (const [sampledAt, bucket] of ordered) {
    const cells = cols.map((key) => {
      const value = bucket.cells[key]
      return value === null || value === undefined ? '' : value
    })
    rows.push([csvCell(sampledAt), bucket.t, ...cells].join(','))
  }
  return rows.join('\n')
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}

// 格式化时间刻度与游标标签，固定 24 小时制，避免随系统区域变化。
export function formatTime(t, withSeconds = false) {
  const date = new Date(t)
  if (!Number.isFinite(date.getTime())) return '—'
  const pad = (value) => String(value).padStart(2, '0')
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return withSeconds ? `${clock}:${pad(date.getSeconds())}` : clock
}
