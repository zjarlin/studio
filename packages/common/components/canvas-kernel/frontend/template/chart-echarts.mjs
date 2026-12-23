// 图表声明的 ECharts 渲染：与 chart-symbol.mjs 的 SVG 几何读同一份 chart spec。
// 画布运行时、图元编辑器预览与导出的 Vue SFC 都从这里取 option，避免出现两套配色与刻度。
//
// 纯函数：不读 DOM、不 import echarts，只产出普通对象（echarts 由调用方持有），
// 所以 Node 测试与源码包导出都能直接调用。渐变/圆角/提示框/动画都放在 option 里，
// 函数型 formatter 在 JSON 序列化导出时会自动省略，导出的 SFC 仍能正常运行。
import { symbolPalette } from '../theme/canvas-theme.mjs'
import { CHART_KINDS, formatChartValue, normalizeCategories, normalizeSeries } from './chart-symbol.mjs'

const STATES = new Set(['idle', 'running', 'alarm', 'offline'])
/** 主色（状态色）与暖色之外的系列补色：保证多序列/多扇区仍分得清。 */
const EXTRA_COLORS = ['#a78bfa', '#34d399', '#fb7185', '#60a5fa']
const TRANSPARENT = 'transparent'

function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function paletteOf(state, theme) {
  const safeState = STATES.has(state) ? state : 'idle'
  return symbolPalette(safeState, theme === 'light' ? 'light' : 'dark')
}

function baseFont(width, height) {
  return Math.max(8, Math.min(12, Math.round(Math.min(width, height) / 16)))
}

/** `#rrggbb` → `rgba(...)`；调色板以外的颜色原样返回，不猜。 */
function tint(hex, opacity) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(hex))
  if (!match) return hex
  const value = Number.parseInt(match[1], 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`
}

const verticalGradient = (color, from, to) => ({
  type: 'linear',
  x: 0,
  y: 0,
  x2: 0,
  y2: 1,
  colorStops: [
    { offset: 0, color: tint(color, from) },
    { offset: 1, color: tint(color, to) }
  ]
})

const areaGradient = (color) => ({
  type: 'linear',
  x: 0,
  y: 0,
  x2: 0,
  y2: 1,
  colorStops: [
    { offset: 0, color: tint(color, 0.28) },
    { offset: 1, color: tint(color, 0) }
  ]
})

function emptyOption(palette, font) {
  return {
    animation: false,
    backgroundColor: TRANSPARENT,
    graphic: [
      {
        type: 'text',
        left: 'center',
        top: 'middle',
        silent: true,
        style: { text: '--', fill: palette.muted, fontSize: font * 1.4, fontWeight: 600 }
      }
    ]
  }
}

function titleOf(spec, palette, font) {
  const text = typeof spec.label === 'string' ? spec.label.trim() : ''
  const unit = typeof spec.unit === 'string' ? spec.unit.trim() : ''
  if (!text && !unit) return undefined
  return {
    text,
    subtext: unit,
    left: 8,
    top: 4,
    itemGap: 2,
    textStyle: { color: palette.outline, fontSize: font + 1, fontWeight: 600 },
    subtextStyle: { color: palette.muted, fontSize: Math.max(8, font - 1) }
  }
}

function tooltipOf(palette, font, trigger, decimals, unit) {
  return {
    trigger,
    confine: true,
    backgroundColor: palette.body,
    borderColor: tint(palette.muted, 0.45),
    borderWidth: 1,
    padding: [6, 10],
    textStyle: { color: palette.outline, fontSize: font },
    valueFormatter: (value) => `${formatChartValue(value, decimals)}${unit}`
  }
}

function gridOf(hasTitle, hasLegend, font) {
  return {
    left: 8,
    right: 12,
    top: hasTitle ? font * 3.2 : font * 0.8,
    bottom: hasLegend ? font * 2.4 : 4,
    containLabel: true
  }
}

function axisStyle(palette, font) {
  return {
    axisLine: { lineStyle: { color: tint(palette.muted, 0.45) } },
    axisTick: { show: false },
    axisLabel: { color: palette.muted, fontSize: font }
  }
}

function valueAxisOf(spec, palette, font, decimals) {
  const min = numeric(spec.min)
  const max = numeric(spec.max)
  return {
    type: 'value',
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    scale: min === undefined,
    splitLine: { lineStyle: { color: tint(palette.muted, 0.16) } },
    axisLabel: { color: palette.muted, fontSize: font, formatter: (value) => formatChartValue(value, decimals) }
  }
}

/** 横轴刻度标签：同一时刻的序列共用一套标签，时间戳转成 HH:mm:ss，其余按原值显示。 */
function labelsOf(xs) {
  return xs.map((x) => {
    if (x < 1e11) return String(x)
    const date = new Date(x)
    const pad = (part) => String(part).padStart(2, '0')
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  })
}

function lineOption(spec, data, ctx) {
  const { palette, colors, font, decimals, unit, hasTitle } = ctx
  const rawSeries = Array.isArray(spec.series) && spec.series.length ? spec.series.slice(0, 6) : null
  const list = rawSeries
    ? rawSeries.map((item, index) => ({
        name: String(item?.label ?? `系列 ${index + 1}`),
        points: normalizeSeries(item?.points ?? item?.data ?? [])
      }))
    : [{ name: typeof spec.label === 'string' ? spec.label : '', points: normalizeSeries(data) }]
  const series = list.filter((item) => item.points.length)
  if (!series.length) return emptyOption(palette, font)
  const xs = [...new Set(series.flatMap((item) => item.points.map((point) => point.x)))].sort((a, b) => a - b)
  const labels = labelsOf(xs)
  const showLegend = series.length > 1
  return {
    animationDuration: 400,
    animationDurationUpdate: 300,
    backgroundColor: TRANSPARENT,
    color: colors,
    title: titleOf(spec, palette, font),
    tooltip: tooltipOf(palette, font, 'axis', decimals, unit),
    legend: showLegend
      ? {
          show: true,
          bottom: 0,
          left: 'center',
          icon: 'roundRect',
          itemWidth: 10,
          itemHeight: 5,
          itemGap: 8,
          textStyle: { color: palette.muted, fontSize: font }
        }
      : undefined,
    grid: gridOf(hasTitle, showLegend, font),
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: labels,
      ...axisStyle(palette, font),
      axisLabel: { color: palette.muted, fontSize: font, show: labels.length <= 12, hideOverlap: true }
    },
    yAxis: valueAxisOf(spec, palette, font, decimals),
    series: series.map((item, index) => {
      const color = colors[index % colors.length]
      const byX = new Map(item.points.map((point) => [point.x, point.y]))
      return {
        type: 'line',
        name: item.name,
        smooth: 0.35,
        showSymbol: item.points.length <= 24,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2.4, color, cap: 'round', join: 'round' },
        itemStyle: { color, borderWidth: 0 },
        emphasis: { focus: 'series' },
        ...(series.length === 1 ? { areaStyle: { color: areaGradient(color) } } : {}),
        data: xs.map((x) => byX.get(x) ?? null)
      }
    })
  }
}

function barOption(spec, data, ctx) {
  const { palette, colors, font, decimals, unit, width, hasTitle } = ctx
  const items = normalizeCategories(data)
  if (!items.length) return emptyOption(palette, font)
  const rotate = items.length > 6 && width < 320 ? 30 : 0
  return {
    animationDuration: 400,
    backgroundColor: TRANSPARENT,
    title: titleOf(spec, palette, font),
    tooltip: {
      ...tooltipOf(palette, font, 'axis', decimals, unit),
      axisPointer: { type: 'shadow', shadowStyle: { color: tint(palette.accent, 0.08) } }
    },
    grid: gridOf(hasTitle, false, font),
    xAxis: {
      type: 'category',
      data: items.map((item) => item.label),
      ...axisStyle(palette, font),
      axisLabel: {
        color: palette.muted,
        fontSize: font,
        interval: 0,
        rotate,
        overflow: 'truncate',
        width: Math.max(28, Math.round(width / Math.min(items.length, 6)) - 4)
      }
    },
    yAxis: valueAxisOf(spec, palette, font, decimals),
    series: [
      {
        type: 'bar',
        barMaxWidth: 28,
        itemStyle: { borderRadius: [5, 5, 0, 0], color: verticalGradient(colors[0], 0.95, 0.35) },
        emphasis: { itemStyle: { color: colors[0] } },
        label: {
          show: width >= 240 && items.length <= 8,
          position: 'top',
          color: palette.outline,
          fontSize: Math.max(8, font - 1),
          formatter: (params) => formatChartValue(params.value, decimals)
        },
        data: items.map((item) => item.value)
      }
    ]
  }
}

function pieOption(spec, data, ctx) {
  const { palette, colors, font, decimals, width, hasTitle } = ctx
  const items = normalizeCategories(data).filter((item) => item.value > 0)
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (!items.length || total <= 0) return emptyOption(palette, font)
  const compact = width < 200
  const centerY = hasTitle ? '58%' : '52%'
  return {
    animationDuration: 450,
    backgroundColor: TRANSPARENT,
    title: titleOf(spec, palette, font),
    tooltip: tooltipOf(palette, font, 'item', decimals, ''),
    graphic:
      width >= 160
        ? [
            {
              type: 'text',
              left: 'center',
              top: hasTitle ? '58%' : '52%',
              silent: true,
              style: {
                text: formatChartValue(total, decimals),
                fill: palette.outline,
                fontSize: font * 1.2,
                fontWeight: 700,
                align: 'center',
                verticalAlign: 'middle'
              }
            }
          ]
        : undefined,
    series: [
      {
        type: 'pie',
        radius: hasTitle ? ['46%', '70%'] : ['52%', '76%'],
        center: ['50%', centerY],
        avoidLabelOverlap: true,
        padAngle: 1.5,
        itemStyle: { borderRadius: 4, borderColor: TRANSPARENT, borderWidth: 2 },
        label: {
          show: !compact,
          color: palette.muted,
          fontSize: font,
          lineHeight: font + 2,
          formatter: '{b}\n{d}%'
        },
        labelLine: {
          show: !compact,
          length: 6,
          length2: 8,
          lineStyle: { color: tint(palette.muted, 0.5) }
        },
        labelLayout: { hideOverlap: true },
        emphasis: { scale: true, scaleSize: 4 },
        data: items.map((item, index) => ({
          name: item.label,
          value: item.value,
          itemStyle: { color: colors[index % colors.length] }
        }))
      }
    ]
  }
}

function gaugeOption(spec, data, ctx) {
  const { palette, colors, font, width, height, decimals, hasTitle } = ctx
  const items = normalizeCategories(data)
  const raw = items.length ? items[0].value : Array.isArray(data) ? Number(data[0]) : Number.NaN
  const low = numeric(spec.min) ?? 0
  const high = numeric(spec.max) ?? 100
  if (!(high > low)) return emptyOption(palette, font)
  const known = Number.isFinite(raw)
  const clamped = known ? Math.min(high, Math.max(low, raw)) : low
  const lineWidth = Math.max(6, Math.round(Math.min(width, height) * 0.09))
  const color = colors[0]
  const unit = typeof spec.unit === 'string' ? spec.unit.trim() : ''
  return {
    animationDuration: 450,
    backgroundColor: TRANSPARENT,
    title: titleOf(spec, palette, font),
    tooltip: tooltipOf(palette, font, 'item', decimals, unit),
    series: [
      {
        type: 'gauge',
        min: low,
        max: high,
        startAngle: 220,
        endAngle: -40,
        center: ['50%', hasTitle ? '60%' : '54%'],
        radius: hasTitle ? '80%' : '88%',
        progress: {
          show: known,
          roundCap: true,
          width: lineWidth,
          itemStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 1,
              y2: 0,
              colorStops: [
                { offset: 0, color: tint(color, 0.65) },
                { offset: 1, color }
              ]
            }
          }
        },
        axisLine: { roundCap: true, lineStyle: { width: lineWidth, color: [[1, tint(palette.muted, 0.22)]] } },
        pointer: { show: false },
        anchor: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        title: { show: Boolean(unit), offsetCenter: [0, '30%'], color: palette.muted, fontSize: font },
        detail: {
          show: true,
          valueAnimation: true,
          offsetCenter: [0, '0%'],
          color: known ? palette.outline : palette.muted,
          fontSize: Math.max(14, Math.round(Math.min(width, height) * 0.2)),
          fontWeight: 700,
          formatter: (value) => (known ? formatChartValue(value, decimals) : '--')
        },
        data: [{ value: clamped, name: unit }]
      }
    ]
  }
}

function radarOption(spec, data, ctx) {
  const { palette, colors, font, decimals, unit, hasTitle } = ctx
  const items = normalizeCategories(data)
  if (items.length < 3) return emptyOption(palette, font)
  const values = items.map((item) => item.value)
  const configuredMax = numeric(spec.max)
  const max = configuredMax !== undefined && configuredMax > 0 ? configuredMax : Math.max(...values, 0) || 1
  const min = numeric(spec.min)
  const color = colors[0]
  const label = typeof spec.label === 'string' ? spec.label : ''
  return {
    animationDuration: 450,
    backgroundColor: TRANSPARENT,
    title: titleOf(spec, palette, font),
    tooltip: tooltipOf(palette, font, 'item', decimals, unit),
    radar: {
      indicator: items.map((item) => ({
        name: item.label.slice(0, 8),
        max,
        ...(min !== undefined ? { min } : {})
      })),
      center: ['50%', hasTitle ? '58%' : '54%'],
      radius: hasTitle ? '60%' : '68%',
      splitNumber: 4,
      shape: 'polygon',
      axisName: { color: palette.muted, fontSize: Math.max(8, font - 1) },
      splitLine: { lineStyle: { color: tint(palette.muted, 0.28) } },
      splitArea: { show: false },
      axisLine: { lineStyle: { color: tint(palette.muted, 0.28) } }
    },
    series: [
      {
        type: 'radar',
        name: label,
        symbol: 'circle',
        symbolSize: 4,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        areaStyle: { color: tint(color, 0.26) },
        data: [{ name: label, value: values }]
      }
    ]
  }
}

/**
 * 图表声明 + 数据 + 渲染上下文 → ECharts option。
 *
 * `data` 为空时回退 `spec.data`（与 chartSymbolParts 同一规则：接口没给数就画示例数据）。
 * 声明不合法或数据不足时返回带 `--` 的空态 option，绝不抛错拖垮画布。
 */
export function chartEchartsOption(spec, data, options = {}) {
  const source = spec && typeof spec === 'object' ? spec : {}
  const width = Math.max(16, Math.min(4096, Number(options.width) || 320))
  const height = Math.max(16, Math.min(4096, Number(options.height) || 180))
  const palette = paletteOf(options.state, options.theme)
  const font = baseFont(width, height)
  if (!CHART_KINDS.includes(source.kind)) return emptyOption(palette, font)
  const colors = [palette.accent, palette.warm, ...EXTRA_COLORS]
  const decimals = Number.isInteger(source.decimals) ? Math.min(6, Math.max(0, source.decimals)) : 1
  const unit = typeof source.unit === 'string' ? source.unit.trim() : ''
  const value = data !== undefined && data !== null ? data : source.data
  const hasTitle = Boolean(
    (typeof source.label === 'string' && source.label.trim()) || (typeof source.unit === 'string' && source.unit.trim())
  )
  const ctx = { palette, colors, font, width, height, decimals, unit, hasTitle }
  switch (source.kind) {
    case 'BAR':
      return barOption(source, value, ctx)
    case 'PIE':
      return pieOption(source, value, ctx)
    case 'GAUGE':
      return gaugeOption(source, value, ctx)
    case 'RADAR':
      return radarOption(source, value, ctx)
    default:
      return lineOption(source, value, ctx)
  }
}
