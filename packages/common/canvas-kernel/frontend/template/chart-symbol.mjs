// 图表图元的几何：选择图表类型 + 数据，输出标准 SVG，再交给 svgSymbolParts 变成 parts。
//
// 只有这一份图表几何实现：大屏图表（scada-ui/dashboard/charts.mjs）与图元工坊的
// 图表图元都从这里取坐标，避免「屏幕上一套、图元里一套」画出来不一样。
// 纯函数，不碰 DOM；数据缺失时画空态，绝不补零伪造曲线。

import { svgSymbolParts } from './svg-symbol.mjs'

/**
 * 固定色序：同一系列在不同图表里颜色稳定。
 * 图元协议只接受调色板 token（accent/accentDim/warm/body/muted/outline），
 * 所以这里按「会被 mapColor 归到不同 token」挑选色值，饼图/多序列才分得清。
 */
export const CHART_COLORS = ['#22d3ee', '#f5a524', '#94a3b8', '#e2e8f0', '#0e7490', '#334155']
export const CHART_TEXT = '#9fb1ce'
export const CHART_VALUE = '#eaf2ff'
export const CHART_GRID = '#233451'
export const CHART_TRACK = '#1a2740'
export const CHART_KINDS = ['LINE', 'BAR', 'PIE', 'GAUGE', 'RADAR']

const round = (value) => Math.round(value * 100) / 100
const escapeXml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]
  )

export function chartColor(index) {
  return CHART_COLORS[index % CHART_COLORS.length]
}

export function formatChartValue(value, decimals = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '--'
  return number.toFixed(Math.min(6, Math.max(0, Math.trunc(decimals))))
}

/** 输入序列归一：数值数组 → 等距点；{x,y} 点列按时间排序并限点数。 */
export function normalizeSeries(data, maximum = 120) {
  const list = Array.isArray(data) ? data : []
  const points = list
    .map((item, index) => {
      if (typeof item === 'number') return { x: index, y: item }
      if (item && typeof item === 'object') {
        if (Array.isArray(item)) return { x: Number(item[0]), y: Number(item[1]) }
        return { x: Number(item.x ?? index), y: Number(item.y) }
      }
      return { x: index, y: Number.NaN }
    })
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .sort((left, right) => left.x - right.x)
  if (points.length <= maximum) return points
  const step = (points.length - 1) / (maximum - 1)
  return Array.from({ length: maximum }, (_, index) => points[Math.round(index * step)])
}

/** 分类序列：（{label,value} | number）→ 柱/饼/雷达用的条目。 */
export function normalizeCategories(data) {
  const list = Array.isArray(data) ? data : []
  return list
    .map((item, index) => {
      if (typeof item === 'number') return { label: String(index + 1), value: item }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        return { label: String(item.label ?? item.name ?? index + 1), value: Number(item.value) }
      }
      if (Array.isArray(item)) return { label: String(item[0]), value: Number(item[1]) }
      return { label: String(index + 1), value: Number.NaN }
    })
    .filter((item) => Number.isFinite(item.value))
    .slice(0, 32)
}

function bounds(points) {
  const values = points.map((point) => point.y)
  if (!values.length) return { min: 0, max: 1 }
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

function empty(width, height) {
  const x = Math.round(width * 0.08)
  const y = Math.round(height * 0.18)
  return `<rect x="${x}" y="${y}" width="${width - x * 2}" height="${height - y * 2}" rx="6" fill="none" stroke="${CHART_GRID}" stroke-dasharray="5 4"/><text x="${round(width / 2)}" y="${round(height / 2 + 4)}" font-size="${Math.max(9, Math.round(height / 16))}" fill="${CHART_TEXT}" text-anchor="middle">--</text>`
}

/** 图例：类型名 + 单位，放在图底部，避免每张图元都要另配文字。 */
function caption(width, height, text) {
  if (!text) return ''
  return `<text x="${round(width / 2)}" y="${round(height - 6)}" font-size="${Math.max(8, Math.round(height / 22))}" fill="${CHART_TEXT}" text-anchor="middle">${escapeXml(text)}</text>`
}

function grid(width, height, ticks) {
  const pad = { left: Math.round(width * 0.12), right: Math.round(width * 0.05), top: Math.round(height * 0.1), bottom: Math.round(height * 0.16) }
  const plotHeight = height - pad.top - pad.bottom
  return {
    pad,
    markup: Array.from({ length: ticks }, (_, index) => {
      const y = round(pad.top + (plotHeight * index) / (ticks - 1))
      return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="${CHART_GRID}" stroke-width="1"/>`
    }).join('')
  }
}

/** 折线支持单序列（data）与多序列（series），多序列共用同一纵轴并带图例。 */
function lineSeries(data, spec) {
  const raw = Array.isArray(spec.series) && spec.series.length ? spec.series : null
  if (!raw) return [{ label: spec.label ?? '', color: chartColor(0), points: normalizeSeries(data) }]
  return raw.slice(0, 6).map((item, index) => ({
    label: String(item?.label ?? ''),
    color: chartColor(index),
    points: normalizeSeries(item?.points ?? item?.data ?? [])
  }))
}

function lineMarkup(width, height, data, spec) {
  const series = lineSeries(data, spec).filter((item) => item.points.length)
  if (!series.length) return empty(width, height)
  const { pad, markup: lines } = grid(width, height, 4)
  const all = series.flatMap((item) => item.points)
  const values = all.map((point) => point.y)
  const min = Math.min(...values)
  const max = Math.max(...values) === min ? min + 1 : Math.max(...values)
  const plotWidth = width - pad.left - pad.right
  const plotHeight = height - pad.top - pad.bottom
  const xs = all.map((point) => point.x)
  const from = Math.min(...xs)
  const to = Math.max(...xs)
  const span = to - from || 1
  const project = (point) => ({
    x: round(pad.left + (plotWidth * (point.x - from)) / span),
    y: round(pad.top + plotHeight - (plotHeight * (point.y - min)) / (max - min))
  })
  const fontSize = Math.max(8, Math.round(height / 22))
  const paths = series
    .map((item) => {
      const d = item.points
        .map((point, index) => {
          const projected = project(point)
          return `${index ? 'L' : 'M'} ${projected.x} ${projected.y}`
        })
        .join(' ')
      return `<path d="${d}" fill="none" stroke="${item.color}" stroke-width="2" stroke-linejoin="round"/>`
    })
    .join('')
  const legend =
    series.length > 1
      ? series
          .map((item, index) => {
            const x = round(width * 0.12) + index * round(width * 0.2)
            return `<rect x="${x}" y="${round(height - 14)}" width="7" height="7" rx="2" fill="${item.color}"/><text x="${x + 11}" y="${round(height - 7)}" font-size="${fontSize}" fill="${CHART_TEXT}">${escapeXml(item.label.slice(0, 10))}</text>`
          })
          .join('')
      : caption(width, height, series[0].label || spec.label)
  return (
    lines +
    paths +
    `<text x="${round(width * 0.02)}" y="${round(pad.top + 4)}" font-size="${fontSize}" fill="${CHART_TEXT}">${formatChartValue(max, spec.decimals)}</text>` +
    `<text x="${round(width * 0.02)}" y="${round(height - pad.bottom + 4)}" font-size="${fontSize}" fill="${CHART_TEXT}">${formatChartValue(min, spec.decimals)}</text>` +
    legend
  )
}

function barMarkup(width, height, data, spec) {
  const items = normalizeCategories(data)
  if (!items.length) return empty(width, height)
  const { pad, markup: lines } = grid(width, height, 4)
  const maximum = Math.max(...items.map((item) => Math.max(0, item.value))) || 1
  const plotWidth = width - pad.left - pad.right
  const plotHeight = height - pad.top - pad.bottom
  const slot = plotWidth / items.length
  const barWidth = Math.max(4, slot * 0.6)
  const fontSize = Math.max(8, Math.round(height / 24))
  const bars = items
    .map((item, index) => {
      const barHeight = round((plotHeight * Math.max(0, item.value)) / maximum)
      const x = round(pad.left + slot * index + (slot - barWidth) / 2)
      const y = round(pad.top + plotHeight - barHeight)
      return (
        `<rect x="${x}" y="${y}" width="${round(barWidth)}" height="${barHeight}" rx="3" fill="${chartColor(index)}" fill-opacity="0.75"/>` +
        `<text x="${round(x + barWidth / 2)}" y="${round(height - pad.bottom + fontSize + 2)}" font-size="${fontSize}" fill="${CHART_TEXT}" text-anchor="middle">${escapeXml(item.label.slice(0, 8))}</text>`
      )
    })
    .join('')
  return lines + bars + caption(width, height, spec.label)
}

function pieMarkup(width, height, data, spec) {
  const items = normalizeCategories(data).filter((item) => item.value > 0)
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (!items.length || total <= 0) return empty(width, height)
  const center = { x: round(width / 2), y: round(height * 0.46) }
  const radius = round(Math.min(width, height) * 0.32)
  let angle = -Math.PI / 2
  const slices = items
    .map((item, index) => {
      const sweep = (item.value / total) * Math.PI * 2
      const start = angle
      const end = angle + sweep
      angle = end
      const x1 = round(center.x + radius * Math.cos(start))
      const y1 = round(center.y + radius * Math.sin(start))
      const x2 = round(center.x + radius * Math.cos(end))
      const y2 = round(center.y + radius * Math.sin(end))
      const large = sweep > Math.PI ? 1 : 0
      return `<path d="M ${center.x} ${center.y} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z" fill="${chartColor(index)}" fill-opacity="0.8" stroke="${chartColor(index)}"/>`
    })
    .join('')
  const donut = `<circle cx="${center.x}" cy="${center.y}" r="${round(radius * 0.55)}" fill="#0b1526"/>`
  const value = `<text x="${center.x}" y="${round(center.y + 5)}" font-size="${Math.max(10, Math.round(height / 12))}" fill="${CHART_VALUE}" text-anchor="middle">${formatChartValue(total, spec.decimals)}</text>`
  return slices + donut + value + caption(width, height, spec.label)
}

function gaugeMarkup(width, height, data, spec) {
  const items = normalizeCategories(data)
  const raw = items.length ? items[0].value : Array.isArray(data) ? Number(data[0]) : Number.NaN
  const low = Number.isFinite(Number(spec.min)) ? Number(spec.min) : 0
  const high = Number.isFinite(Number(spec.max)) ? Number(spec.max) : 100
  if (!(high > low)) return empty(width, height)
  const known = Number.isFinite(raw)
  const clamped = known ? Math.min(high, Math.max(low, raw)) : low
  const ratio = (clamped - low) / (high - low)
  const center = { x: round(width / 2), y: round(height * 0.62) }
  const radius = round(Math.min(width, height) * 0.36)
  const startAngle = Math.PI * 0.75
  const sweep = Math.PI * 1.5
  const point = (angle) => ({ x: round(center.x + radius * Math.cos(angle)), y: round(center.y + radius * Math.sin(angle)) })
  const from = point(startAngle)
  const to = point(startAngle + sweep)
  const valueEnd = point(startAngle + sweep * ratio)
  return (
    `<path d="M ${from.x} ${from.y} A ${radius} ${radius} 0 1 1 ${to.x} ${to.y}" fill="none" stroke="${CHART_TRACK}" stroke-width="${Math.max(6, Math.round(radius / 8))}" stroke-linecap="round"/>` +
    (known
      ? `<path d="M ${from.x} ${from.y} A ${radius} ${radius} 0 ${sweep * ratio > Math.PI ? 1 : 0} 1 ${valueEnd.x} ${valueEnd.y}" fill="none" stroke="${chartColor(0)}" stroke-width="${Math.max(6, Math.round(radius / 8))}" stroke-linecap="round"/>`
      : '') +
    `<text x="${center.x}" y="${round(center.y - 2)}" font-size="${Math.max(10, Math.round(radius / 3))}" fill="${CHART_VALUE}" text-anchor="middle">${known ? formatChartValue(clamped, spec.decimals) : '--'}</text>` +
    `<text x="${center.x}" y="${round(center.y + Math.round(radius / 5))}" font-size="${Math.max(8, Math.round(radius / 7))}" fill="${CHART_TEXT}" text-anchor="middle">${escapeXml(spec.unit ?? '')}</text>` +
    caption(width, height, spec.label)
  )
}

function radarMarkup(width, height, data, spec) {
  const items = normalizeCategories(data)
  if (items.length < 3) return empty(width, height)
  const maximum = Math.max(...items.map((item) => item.value)) || 1
  const center = { x: round(width / 2), y: round(height * 0.48) }
  const radius = round(Math.min(width, height) * 0.32)
  const angleAt = (index) => -Math.PI / 2 + (Math.PI * 2 * index) / items.length
  const rings = [0.25, 0.5, 0.75, 1]
    .map((ratio) =>
      `<polygon points="${items
        .map((_, index) => {
          const angle = angleAt(index)
          return `${round(center.x + radius * ratio * Math.cos(angle))},${round(center.y + radius * ratio * Math.sin(angle))}`
        })
        .join(' ')}" fill="none" stroke="${CHART_GRID}" stroke-width="1"/>`
    )
    .join('')
  const shape = items
    .map((item, index) => {
      const angle = angleAt(index)
      const ratio = Math.min(1, Math.max(0, item.value / maximum))
      return `${round(center.x + radius * ratio * Math.cos(angle))},${round(center.y + radius * ratio * Math.sin(angle))}`
    })
    .join(' ')
  return (
    rings +
    `<polygon points="${shape}" fill="${chartColor(0)}" fill-opacity="0.28" stroke="${chartColor(0)}" stroke-width="2"/>` +
    caption(width, height, spec.label)
  )
}

/** 图表类型 → SVG 片段；未知类型返回空态，避免单个图元拖垮整张画面。 */
export function chartSymbolSvg(spec, width = 320, height = 180, value) {
  const safe = spec && typeof spec === 'object' ? spec : {}
  const data = value !== undefined && value !== null ? value : safe.data
  const w = Math.max(16, Math.min(1024, Number(width) || 320))
  const h = Math.max(16, Math.min(1024, Number(height) || 180))
  const markup = (() => {
    switch (safe.kind) {
      case 'LINE':
        return lineMarkup(w, h, data, safe)
      case 'BAR':
        return barMarkup(w, h, data, safe)
      case 'PIE':
        return pieMarkup(w, h, data, safe)
      case 'GAUGE':
        return gaugeMarkup(w, h, data, safe)
      case 'RADAR':
        return radarMarkup(w, h, data, safe)
      default:
        return empty(w, h)
    }
  })()
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="none"/>${markup}</svg>`
}

/** 图表声明的白名单校验：只接受可序列化的展示参数与示例数据。 */
export function normalizeChartSpec(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图表图元需要图表声明对象')
  }
  const allowed = new Set(['kind', 'label', 'unit', 'decimals', 'min', 'max', 'data', 'series'])
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    throw new Error('图表声明包含未支持字段')
  }
  if (!CHART_KINDS.includes(value.kind)) {
    throw new Error('图表类型只支持 LINE、BAR、PIE、GAUGE、RADAR')
  }
  const text = (entry, maximum) => {
    if (entry === undefined) return undefined
    if (typeof entry !== 'string' || entry.length > maximum) throw new Error('图表文本字段无效')
    return entry
  }
  const decimals = value.decimals ?? 1
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
    throw new Error('图表小数位应为 0 至 6 的整数')
  }
  const range = (entry, name) => {
    if (entry === undefined) return undefined
    if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new Error(`图表${name}应为有限数值`)
    return entry
  }
  const data = value.data
  if (data !== undefined) {
    if (!Array.isArray(data) || data.length > 240) throw new Error('图表示例数据应为不超过 240 项的数组')
    const serialized = JSON.stringify(data).length
    if (serialized > 20000) throw new Error('图表示例数据过大')
  }
  return {
    kind: value.kind,
    ...(text(value.label, 80) !== undefined ? { label: text(value.label, 80) } : {}),
    ...(text(value.unit, 24) !== undefined ? { unit: text(value.unit, 24) } : {}),
    decimals,
    ...(range(value.min, '最小值') !== undefined ? { min: range(value.min, '最小值') } : {}),
    ...(range(value.max, '最大值') !== undefined ? { max: range(value.max, '最大值') } : {}),
    ...(data !== undefined ? { data: data.map((item) => item) } : {}),
    ...(Array.isArray(value.series) ? { series: value.series } : {})
  }
}

// 图表 → 图元 parts：画布、缩略图、导出与运行态取值共用这一条路径。
// 解析结果按「声明 + 尺寸 + 数据」缓存，轮询刷新时同一份数据不会重复解析 SVG。
const partsCache = new Map()

export function chartSymbolParts(spec, width = 320, height = 180, data) {
  const key = JSON.stringify([spec ?? null, width, height, data ?? null])
  const cached = partsCache.get(key)
  if (cached) return cached
  // 运行期接口数据缺失时退回图元自带的示例数据，保证设计态也有内容可看。
  const value = data !== undefined && data !== null ? data : spec?.data
  const { parts } = svgSymbolParts(chartSymbolSvg(spec, width, height, value), { width, height })
  partsCache.set(key, parts)
  if (partsCache.size > 200) partsCache.delete(partsCache.keys().next().value)
  return parts
}
