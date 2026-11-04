// 大屏图表几何：纯函数输出 SVG 片段，不接触 DOM、画布与网络。
// 数据来自宿主注入的实时读数；本模块不做取数、不做插值、不对坏质量补零。

export const CHART_STYLE = Object.freeze({
  palette: ['#22d3ee', '#3b82f6', '#a78bfa', '#34d399', '#f5a524', '#f2544b'],
  text: '#9fb1ce',
  value: '#eaf2ff',
  grid: '#233451',
  track: '#1a2740',
  alarm: '#f2544b'
})

const WIDE = [0, 0, 600, 300]
const SQUARE = [0, 0, 300, 300]

const round = (value) => Math.round(value * 100) / 100
const escapeXml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]
  )

/** 系列颜色按索引固定，保证同一仪表在多屏之间颜色稳定。 */
export function seriesColor(index, style = CHART_STYLE) {
  const palette = style.palette ?? CHART_STYLE.palette
  return palette[index % palette.length]
}

export function formatValue(value, decimals = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '--'
  return number.toFixed(Math.min(6, Math.max(0, Math.trunc(decimals))))
}

/** 输入有限数值序列，输出按时间升序、点数受限的采样，非数值点直接丢弃。 */
export function normalizePoints(points, maximum = 120) {
  const clean = (points ?? [])
    .filter((point) => Number.isFinite(Number(point?.x)) && Number.isFinite(Number(point?.y)))
    .map((point) => ({ x: Number(point.x), y: Number(point.y) }))
    .sort((left, right) => left.x - right.x)
  if (clean.length <= maximum) return clean
  const step = (clean.length - 1) / (maximum - 1)
  return Array.from({ length: maximum }, (_, index) => clean[Math.round(index * step)])
}

function bounds(series) {
  const values = series.flatMap((item) => item.points.map((point) => point.y))
  if (!values.length) return { min: 0, max: 1 }
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

const PAD = { left: 56, right: 16, top: 18, bottom: 30 }

function grid(width, height, ticks, style) {
  const plotHeight = height - PAD.top - PAD.bottom
  return Array.from({ length: ticks }, (_, index) => {
    const y = round(PAD.top + (plotHeight * index) / (ticks - 1))
    return `<line x1="${PAD.left}" y1="${y}" x2="${width - PAD.right}" y2="${y}" stroke="${style.grid}" stroke-width="1"/>`
  }).join('')
}

/** 折线/趋势图；无数据时返回空态提示而不是零值曲线。 */
export function lineChart({ series = [], style = CHART_STYLE, ticks = 4 } = {}) {
  const [width, height] = [WIDE[2], WIDE[3]]
  const active = series.filter((item) => item.points?.length)
  if (!active.length) {
    return { viewBox: WIDE.join(' '), markup: emptyMarkup(width, height, style) }
  }
  const { min, max } = bounds(active)
  const plotWidth = width - PAD.left - PAD.right
  const plotHeight = height - PAD.top - PAD.bottom
  const allX = active.flatMap((item) => item.points.map((point) => point.x))
  const from = Math.min(...allX)
  const to = Math.max(...allX)
  const span = to - from || 1
  const project = (point) => ({
    x: round(PAD.left + (plotWidth * (point.x - from)) / span),
    y: round(PAD.top + plotHeight - (plotHeight * (point.y - min)) / (max - min))
  })
  const paths = active
    .map((item, index) => {
      const color = item.color ?? seriesColor(index, style)
      const d = item.points
        .map((point, position) => {
          const projected = project(point)
          return `${position ? 'L' : 'M'} ${projected.x} ${projected.y}`
        })
        .join(' ')
      return `<path data-series="${escapeXml(item.label ?? index)}" d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`
    })
    .join('')
  const labels = active
    .map((item, index) => {
      const x = 8 + index * 108
      return `<rect x="${x}" y="${height - 16}" width="8" height="8" rx="2" fill="${item.color ?? seriesColor(index, style)}"/><text x="${x + 14}" y="${height - 8}" font-size="11" fill="${style.text}">${escapeXml(item.label ?? '')}</text>`
    })
    .join('')
  const axis = `<text x="8" y="${PAD.top + 4}" font-size="11" fill="${style.text}">${formatValue(max, 2)}</text><text x="8" y="${height - PAD.bottom + 4}" font-size="11" fill="${style.text}">${formatValue(min, 2)}</text>`
  return { viewBox: WIDE.join(' '), markup: `${grid(width, height, ticks, style)}${paths}${labels}${axis}` }
}

/** 柱状图；值为负数或非数值的条目直接跳过。 */
export function barChart({ series = [], style = CHART_STYLE } = {}) {
  const [width, height] = [WIDE[2], WIDE[3]]
  const items = series.filter((item) => Number.isFinite(Number(item.value)))
  if (!items.length) {
    return { viewBox: WIDE.join(' '), markup: emptyMarkup(width, height, style) }
  }
  const maximum = Math.max(...items.map((item) => Math.max(0, Number(item.value)))) || 1
  const plotWidth = width - PAD.left - PAD.right
  const plotHeight = height - PAD.top - PAD.bottom
  const slot = plotWidth / items.length
  const bars = items
    .map((item, index) => {
      const value = Math.max(0, Number(item.value))
      const barHeight = round((plotHeight * value) / maximum)
      const x = round(PAD.left + slot * index + slot * 0.18)
      const barWidth = round(slot * 0.64)
      const y = round(PAD.top + plotHeight - barHeight)
      const color = item.color ?? seriesColor(index, style)
      return `<rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="3" fill="${color}" fill-opacity="0.72"/><text x="${round(x + barWidth / 2)}" y="${height - 16}" font-size="11" fill="${style.text}" text-anchor="middle">${escapeXml(item.label ?? '')}</text><text x="${round(x + barWidth / 2)}" y="${round(y - 6)}" font-size="11" fill="${style.value}" text-anchor="middle">${formatValue(value, 1)}</text>`
    })
    .join('')
  return { viewBox: WIDE.join(' '), markup: `${grid(width, height, 4, style)}${bars}` }
}

/** 饼图/环形图；全零数据视为不可绘制，避免除零。 */
export function pieChart({ slices = [], style = CHART_STYLE, donut = 0.55 } = {}) {
  const [width, height] = [SQUARE[2], SQUARE[3]]
  const items = slices.map((item) => ({ label: item.label ?? '', value: Number(item.value) })).filter((item) => Number.isFinite(item.value) && item.value > 0)
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (!items.length || total <= 0) {
    return { viewBox: SQUARE.join(' '), markup: emptyMarkup(width, height, style) }
  }
  const center = { x: 150, y: 132 }
  const radius = 96
  let angle = -Math.PI / 2
  const parts = items
    .map((item, index) => {
      const sweep = (item.value / total) * Math.PI * 2
      const start = angle
      const end = angle + sweep
      angle = end
      const color = seriesColor(index, style)
      const x1 = round(center.x + radius * Math.cos(start))
      const y1 = round(center.y + radius * Math.sin(start))
      const x2 = round(center.x + radius * Math.cos(end))
      const y2 = round(center.y + radius * Math.sin(end))
      const large = sweep > Math.PI ? 1 : 0
      const percent = round((item.value / total) * 100)
      return `<path d="M ${center.x} ${center.y} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z" fill="${color}" fill-opacity="0.78" stroke="${color}"/><text x="${center.x}" y="${round(center.y + 4)}" font-size="10" fill="${style.text}" text-anchor="middle">${percent}%</text>`
    })
    .join('')
  const ring = donut > 0 ? `<circle cx="${center.x}" cy="${center.y}" r="${round(radius * donut)}" fill="#0b1526"/>` : ''
  return { viewBox: SQUARE.join(' '), markup: `${parts}${ring}` }
}

/** 圆形仪表；量程必须为正，超量程时钳制但不伪装成正常质量。 */
export function gaugeChart({ value, min = 0, max = 100, label = '', unit = '', decimals = 1, style = CHART_STYLE } = {}) {
  const [width, height] = [SQUARE[2], SQUARE[3]]
  const low = Number.isFinite(Number(min)) ? Number(min) : 0
  const high = Number.isFinite(Number(max)) ? Number(max) : 100
  if (!(high > low)) return { viewBox: SQUARE.join(' '), markup: emptyMarkup(width, height, style) }
  const raw = Number(value)
  const known = Number.isFinite(raw)
  const clamped = known ? Math.min(high, Math.max(low, raw)) : low
  const ratio = (clamped - low) / (high - low)
  const center = { x: 150, y: 172 }
  const radius = 104
  const startAngle = Math.PI * 0.75
  const sweep = Math.PI * 1.5
  const point = (angle) => ({ x: round(center.x + radius * Math.cos(angle)), y: round(center.y + radius * Math.sin(angle)) })
  const trackStart = point(startAngle)
  const trackEnd = point(startAngle + sweep)
  const valueEnd = point(startAngle + sweep * ratio)
  const valueLarge = sweep * ratio > Math.PI ? 1 : 0
  const trackLarge = sweep > Math.PI ? 1 : 0
  const color = known ? seriesColor(0, style) : style.track
  return {
    viewBox: SQUARE.join(' '),
    markup:
      `<path d="M ${trackStart.x} ${trackStart.y} A ${radius} ${radius} 0 ${trackLarge} 1 ${trackEnd.x} ${trackEnd.y}" fill="none" stroke="${style.track}" stroke-width="12" stroke-linecap="round"/>` +
      (known
        ? `<path d="M ${trackStart.x} ${trackStart.y} A ${radius} ${radius} 0 ${valueLarge} 1 ${valueEnd.x} ${valueEnd.y}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"/>`
        : '') +
      `<text x="${center.x}" y="${center.y - 4}" font-size="30" fill="${style.value}" text-anchor="middle" font-family="ui-monospace,monospace">${known ? formatValue(clamped, decimals) : '--'}</text>` +
      `<text x="${center.x}" y="${center.y + 18}" font-size="12" fill="${style.text}" text-anchor="middle">${escapeXml(unit)}</text>` +
      `<text x="${center.x}" y="${height - 18}" font-size="12" fill="${style.text}" text-anchor="middle">${escapeXml(label)}</text>`
  }
}

/** 雷达图；每个轴取值 0..1，超出范围钳制。 */
export function radarChart({ axes = [], style = CHART_STYLE } = {}) {
  const [width, height] = [SQUARE[2], SQUARE[3]]
  const items = axes.filter((axis) => Number.isFinite(Number(axis.value)))
  if (items.length < 3) {
    return { viewBox: SQUARE.join(' '), markup: emptyMarkup(width, height, style) }
  }
  const center = { x: 150, y: 148 }
  const radius = 96
  const angleAt = (index) => -Math.PI / 2 + (Math.PI * 2 * index) / items.length
  const rings = [0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const points = items
        .map((_, index) => {
          const angle = angleAt(index)
          return `${round(center.x + radius * ratio * Math.cos(angle))},${round(center.y + radius * ratio * Math.sin(angle))}`
        })
        .join(' ')
      return `<polygon points="${points}" fill="none" stroke="${style.grid}" stroke-width="1"/>`
    })
    .join('')
  const shape = items
    .map((axis, index) => {
      const angle = angleAt(index)
      const ratio = Math.min(1, Math.max(0, Number(axis.value)))
      return `${round(center.x + radius * ratio * Math.cos(angle))},${round(center.y + radius * ratio * Math.sin(angle))}`
    })
    .join(' ')
  const labels = items
    .map((axis, index) => {
      const angle = angleAt(index)
      const x = round(center.x + (radius + 18) * Math.cos(angle))
      const y = round(center.y + (radius + 18) * Math.sin(angle))
      return `<text x="${x}" y="${round(y + 4)}" font-size="11" fill="${style.text}" text-anchor="middle">${escapeXml(axis.label ?? '')}</text>`
    })
    .join('')
  return { viewBox: SQUARE.join(' '), markup: `${rings}<polygon points="${shape}" fill="${seriesColor(0, style)}" fill-opacity="0.28" stroke="${seriesColor(0, style)}" stroke-width="2"/>${labels}` }
}

export function emptyMarkup(width, height, style = CHART_STYLE) {
  return `<rect x="${PAD.left - 40}" y="${PAD.top}" width="${width - PAD.left - PAD.right + 40}" height="${height - PAD.top - PAD.bottom}" rx="6" fill="none" stroke="${style.grid}" stroke-dasharray="5 4"/><text x="${width / 2}" y="${height / 2}" font-size="12" fill="${style.text}" text-anchor="middle">--</text>`
}

/** 按图表类型分发；未知类型返回空态而不是抛错，避免单个组件拖垮整屏。 */
export function chartMarkup(kind, options) {
  const style = options?.style ?? CHART_STYLE
  switch (kind) {
    case 'LINE':
      return lineChart({ ...options, style })
    case 'BAR':
      return barChart({ ...options, style })
    case 'PIE':
      return pieChart({ ...options, style })
    case 'GAUGE':
      return gaugeChart({ ...options, style })
    case 'RADAR':
      return radarChart({ ...options, style })
    default:
      return { viewBox: WIDE.join(' '), markup: emptyMarkup(WIDE[2], WIDE[3], style) }
  }
}
