// 统计控件（白皮书 §5.7.1）：直方图、饼图、圆形仪表、雷达图等用于数据统计分析的图形控件，
// 支持使用历史数据或关联变量实时绘制，并提供属性丰富的样式表以适配工程整体风格。
// 内核负责各控件的几何/数值计算与样式表解析；纯计算，不接触 DOM 与后端。

/** 统计控件类型。 */
export const CHART_KINDS = {
  HISTOGRAM: 'HISTOGRAM', // 直方图
  PIE: 'PIE', // 饼图
  GAUGE: 'GAUGE', // 圆形仪表
  RADAR: 'RADAR' // 雷达图
}

/** 样式表：属性丰富的默认主题，可覆盖以适配工程风格。 */
export const DEFAULT_STYLE = {
  palette: ['#2979ff', '#00c853', '#ff9100', '#d50000', '#aa00ff', '#00b8d4'],
  background: '#1e1e28',
  text: '#f0f0f0',
  grid: '#3a3a48',
  gaugeTrack: '#3a3a48',
  fontFamily: 'sans-serif',
  fontSize: 12
}

/** 合并样式表：以默认主题为底，覆盖传入项；非法字段直接报错。 */
export function resolveStyle(overrides = {}) {
  const style = { ...DEFAULT_STYLE, ...overrides }
  for (const key of ['background', 'text', 'grid', 'gaugeTrack', 'fontFamily']) {
    if (typeof style[key] !== 'string' || !style[key]) throw new Error(`样式字段非法：${key}`)
  }
  if (!Array.isArray(style.palette) || style.palette.length === 0) throw new Error('调色板必须是非空数组')
  if (!(Number(style.fontSize) > 0)) throw new Error('字号必须为正数')
  return style
}

/**
 * 直方图：把数值序列按分箱统计频数。
 * @param values 数值序列；@param options.bins 分箱数（默认 10）
 * @returns { min, max, width, bins: [{ from, to, count }] }
 */
export function histogram(values, options = {}) {
  const numbers = (values ?? []).map(Number).filter((value) => Number.isFinite(value))
  if (numbers.length === 0) throw new Error('直方图至少需要一个数值')
  const bins = Math.max(1, Math.floor(Number(options.bins ?? 10)))
  const min = Math.min(...numbers)
  const max = Math.max(...numbers)
  // 全部相同值时用一个箱盛放，避免除零。
  const width = max === min ? 1 : (max - min) / bins
  const result = Array.from({ length: max === min ? 1 : bins }, (_, index) => ({
    from: min + index * width,
    to: min + (index + 1) * width,
    count: 0
  }))
  for (const value of numbers) {
    const index = max === min ? 0 : Math.min(result.length - 1, Math.floor((value - min) / width))
    result[index].count += 1
  }
  return { min, max, width, bins: result }
}

/**
 * 饼图：把各分段换算为角度与百分比。
 * @param slices [{ label, value }]；值必须为非负数且至少一项为正。
 */
export function pie(slices, style = DEFAULT_STYLE) {
  const items = (slices ?? []).map((slice) => ({
    label: requireText(slice?.label, '饼图分段缺少标签'),
    value: Number(slice?.value ?? 0)
  }))
  if (items.length === 0) throw new Error('饼图至少需要一个分段')
  if (items.some((item) => !Number.isFinite(item.value) || item.value < 0)) throw new Error('饼图分段值必须为非负数')
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (total <= 0) throw new Error('饼图分段值之和必须为正')
  let startAngle = 0
  return items.map((item, index) => {
    const ratio = item.value / total
    const angle = ratio * 360
    const slice = {
      label: item.label,
      value: item.value,
      ratio,
      percent: ratio * 100,
      startAngle,
      endAngle: startAngle + angle,
      color: style.palette[index % style.palette.length]
    }
    startAngle += angle
    return slice
  })
}

/**
 * 圆形仪表：按量程把当前值换算为指针角度与状态。
 * @param options { min, max, value, thresholds? }
 *   thresholds 为分级阈值（升序），命中区间决定颜色。
 */
export function gauge(options, style = DEFAULT_STYLE) {
  const min = Number(options?.min ?? 0)
  const max = Number(options?.max ?? 100)
  if (!(max > min)) throw new Error('仪表量程必须 max > min')
  const raw = Number(options?.value ?? min)
  // 超量程夹取，避免指针越界。
  const value = Math.min(max, Math.max(min, raw))
  const ratio = (value - min) / (max - min)
  const angle = -90 + ratio * 360
  const thresholds = (options?.thresholds ?? []).map(Number)
  let level = 0
  for (const threshold of thresholds) {
    if (value >= threshold) level += 1
  }
  return {
    min,
    max,
    value,
    clamped: raw !== value,
    ratio,
    angle,
    level,
    color: style.palette[Math.min(level, style.palette.length - 1)]
  }
}

/**
 * 雷达图：把多个维度（各自量程）归一化到 0..1，并计算顶点坐标。
 * @param axes [{ label, min, max, value }]；@param options.radius 半径
 */
export function radar(axes, options = {}) {
  const items = (axes ?? []).map((axis) => ({
    label: requireText(axis?.label, '雷达图维度缺少标签'),
    min: Number(axis?.min ?? 0),
    max: Number(axis?.max ?? 100),
    value: Number(axis?.value ?? 0)
  }))
  if (items.length < 3) throw new Error('雷达图至少需要三个维度')
  const radius = Number(options.radius ?? 100)
  const step = (2 * Math.PI) / items.length
  const points = items.map((axis, index) => {
    if (!(axis.max > axis.min)) throw new Error(`雷达图维度量程非法：${axis.label}`)
    const ratio = Math.min(1, Math.max(0, (axis.value - axis.min) / (axis.max - axis.min)))
    // 顶点从正上方开始、顺时针排列。
    const angle = -Math.PI / 2 + index * step
    return {
      label: axis.label,
      ratio,
      angle,
      x: radius * ratio * Math.cos(angle),
      y: radius * ratio * Math.sin(angle)
    }
  })
  return { radius, step, points }
}

/** 控件目录与能力说明。 */
export function chartCatalog() {
  return [
    { kind: CHART_KINDS.HISTOGRAM, label: '直方图', input: '数值序列', realtime: true },
    { kind: CHART_KINDS.PIE, label: '饼图', input: '分段数据', realtime: true },
    { kind: CHART_KINDS.GAUGE, label: '圆形仪表', input: '单值+量程', realtime: true },
    { kind: CHART_KINDS.RADAR, label: '雷达图', input: '多维度', realtime: true }
  ]
}

/**
 * 实时绘制：把「历史数据或关联变量」的取值喂给控件，返回控件数据。
 * 支持以最近一次取值或整段历史绘制。
 * @param kind 控件类型；@param series { key, points }；@param options 控件参数
 */
export function render(kind, series, options = {}) {
  const value = String(kind ?? '').toUpperCase()
  if (!Object.values(CHART_KINDS).includes(value)) throw new Error(`未知统计控件：${kind}`)
  const points = (series?.points ?? []).map((point) => Number(point?.v)).filter((item) => Number.isFinite(item))
  const style = resolveStyle(options.style)
  switch (value) {
    case CHART_KINDS.HISTOGRAM:
      // 直方图用整段历史。
      return { kind: value, data: histogram(points, { bins: options.bins }), style }
    case CHART_KINDS.PIE:
      return { kind: value, data: pie(options.slices ?? [], style), style }
    case CHART_KINDS.GAUGE:
      // 仪表用最新值。
      return { kind: value, data: gauge({ ...options, value: points.length ? points[points.length - 1] : options.value }, style), style }
    case CHART_KINDS.RADAR:
      return { kind: value, data: radar(options.axes ?? [], options), style }
    default:
      throw new Error(`未实现的统计控件：${kind}`)
  }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
