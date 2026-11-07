// 3D 内折线图（ReChart）命令与越限色带（白皮书 §5.7.3 / §5.7.4 趋势图）。
// 纯函数内核：命令校验 + 越限阈值色带计算，不接触 DOM、Canvas 与后端。
//
// 证据：/opt/realscada-target/refs/3d-contract.md §4（逆向自随包
// web3d/ReChart 应用与 web3d/shaperechart.js）。

/**
 * ReChart 命令号（原实现枚举 `Je`）。数值逐字对应，便于与既有画面资产互操作。
 */
export const RECHART_COMMANDS = {
  SET_LABELS: 0,
  SET_SERIES: 1,
  SET_DATA: 2,
  SET_TITLE: 3,
  SET_BG_COLOR: 4,
  SET_REALTIME_DATA: 5,
  SET_LINE_STYLE: 6,
  SET_X_AXIS: 7,
  SET_Y_AXIS: 8,
  SET_LEGEND: 9,
  SET_CHART_TYPE: 10,
  SET_HORIZONTAL_BAR: 11,
  SET_MULTI_Y: 12,
  SET_PLUGINS: 13,
  SET_ALL_OPTIONS: 14,
  SET_SCALES: 15
}

const COMMAND_TO_NAME = new Map(Object.entries(RECHART_COMMANDS).map(([name, type]) => [type, name]))

/** 复位的命令号（原实现 modShapeReChart 的 reset 用 type 14）。 */
export const RECHART_RESET_TYPE = RECHART_COMMANDS.SET_ALL_OPTIONS

/**
 * 可用图型。`module` 为原实现懒加载的图表组件名（My3dSurface 为三维曲面）。
 */
export const CHART_TYPES = {
  LINE: { code: 'LINE', label: '折线图', module: 'MyLine' },
  BAR: { code: 'BAR', label: '柱状图', module: 'MyBar' },
  PIE: { code: 'PIE', label: '饼图', module: 'MyPie' },
  DOUGHNUT: { code: 'DOUGHNUT', label: '环形图', module: 'MyDoughnut' },
  SURFACE_3D: { code: 'SURFACE_3D', label: '三维曲面', module: 'My3dSurface' }
}

const CHART_TYPE_BY_CODE = new Map(Object.values(CHART_TYPES).map((item) => [item.code, item]))

/** 命令号 → 名称，未知返回 null。 */
export function rechartCommandName(type) {
  return COMMAND_TO_NAME.get(Number(type)) ?? null
}

/**
 * 解析越限阈值串。原实现格式为 `"下限;下限色;上限;上限色"`，
 * 任一字段为 `_` 表示该侧不设限（`_` 也可能是空串或缺失）。
 * @param text 例如 `"0;#ff0000;100;#0000ff"`、`"_;_;90;#f00"`
 */
export function parseLimitConf(text) {
  if (text === null || text === undefined || String(text).trim() === '') {
    return { min: null, minColor: null, max: null, maxColor: null }
  }
  const parts = String(text).split(';')
  const readNumber = (raw) => {
    const value = String(raw ?? '').trim()
    if (value === '' || value === '_') return null
    const number = Number(value)
    if (!Number.isFinite(number)) throw new Error(`越限阈值不是数值：${raw}`)
    return number
  }
  const readColor = (raw) => {
    const value = String(raw ?? '').trim()
    return value === '' || value === '_' ? null : value
  }
  const min = readNumber(parts[0])
  const minColor = readColor(parts[1])
  const max = readNumber(parts[2])
  const maxColor = readColor(parts[3])
  // 色与阈值必须成对，否则该侧无效（原实现同样要求两者都非空）。
  return {
    min,
    minColor: min === null ? null : minColor,
    max,
    maxColor: max === null ? null : maxColor
  }
}

/**
 * 按值域把越限区间展开为值空间色带（升序）：
 * 低于下限用下限色、区间内用线色、高于上限用上限色；未设限的一侧不产生色带。
 * @param limitConf 见 parseLimitConf；@param lineColor 正常区间线色
 */
export function limitBands(limitConf, lineColor = 'gray') {
  const parsed = typeof limitConf === 'string' ? parseLimitConf(limitConf) : limitConf
  const bands = []
  if (parsed.min !== null && parsed.max !== null && parsed.min > parsed.max) throw new Error('越限下限不能大于上限')
  if (parsed.min !== null) bands.push({ from: null, to: parsed.min, color: parsed.minColor ?? lineColor })
  bands.push({ from: parsed.min, to: parsed.max, color: lineColor })
  if (parsed.max !== null) bands.push({ from: parsed.max, to: null, color: parsed.maxColor ?? lineColor })
  return bands
}

/**
 * 计算线性渐变的色标（offset 升序，0=图表顶部、1=底部），供渲染层直接套用。
 * 偏移由「阈值在值域轴上的位置」换算，并做半线宽补偿（与原实现同样的 0.5 像素补偿思路）。
 *
 * 与 RealSCADA 的差异（有意为之）：原实现的渐变色标在「上下限同时存在」时参数顺序错位，
 * 导致上限区被涂成下限色、下限区被涂成线色（同一函数的 y() 里 min/max 色与阈值交叉传入）。
 * 本实现按白皮书语义取正确方向：低于下限用下限色、区间内用线色、高于上限用上限色，
 * 并保持偏移单调不减，避免渲染层依赖画布对乱序色标的隐式排序。
 * @param limitConf 见 parseLimitConf
 * @param domain 当前值域 { min, max }
 * @param lineColor 正常区间线色
 * @param lineWidth 线宽（原实现用半线宽做 0.5 像素补偿，此处按值域比例折算）
 */
export function limitGradientStops(limitConf, domain, lineColor = 'gray', lineWidth = 2) {
  const parsed = typeof limitConf === 'string' ? parseLimitConf(limitConf) : limitConf
  const { min: dMin, max: dMax } = requireDomain(domain)
  if (dMax === dMin) throw new Error('值域上下限不能相同')
  const span = dMax - dMin
  const halfLine = (Number(lineWidth) || 0) / 2
  // 值 → 渐变偏移：值越大越靠上，偏移越小。
  const offsetOf = (value, direction) => {
    const raw = 1 - (value - dMin + direction * halfLine) / span
    return Math.max(0, Math.min(1, raw))
  }
  const hasMin = parsed.min !== null && parsed.minColor !== null
  const hasMax = parsed.max !== null && parsed.maxColor !== null
  if (!hasMin && !hasMax) return [{ offset: 0, color: lineColor }]
  const stops = []
  const push = (offset, color) => {
    if (stops.length === 0 || stops[stops.length - 1].color !== color) stops.push({ offset, color })
  }
  if (hasMin && !hasMax) {
    const at = offsetOf(parsed.min, -0.5)
    push(0, parsed.minColor)
    push(at, lineColor)
    push(1, lineColor)
  } else if (!hasMin && hasMax) {
    const at = offsetOf(parsed.max, 0.5)
    push(0, lineColor)
    push(at, lineColor)
    push(at, parsed.maxColor)
    push(1, parsed.maxColor)
  } else {
    const minAt = offsetOf(parsed.min, -0.5)
    const maxAt = offsetOf(parsed.max, 0.5)
    push(0, parsed.maxColor)
    push(maxAt, parsed.maxColor)
    push(maxAt, lineColor)
    push(minAt, lineColor)
    push(minAt, parsed.minColor)
    push(1, parsed.minColor)
  }
  return stops
}

/**
 * 校验 ReChart 命令。未知命令号、缺失必填载荷都显式报错。
 * @param command { type, ...payload }
 */
export function normalizeRechartCommand(command) {
  const type = Number(command?.type)
  const name = rechartCommandName(type)
  if (name === null) throw new Error(`未知 ReChart 命令：${command?.type}`)
  const payload = command ?? {}
  switch (name) {
    case 'SET_LABELS':
      return { type, command: name, labels: requireList(payload.labels, '类别轴'), random: Boolean(payload.random) }
    case 'SET_SERIES':
      return { type, command: name, series: requireList(payload.series, '数据集'), random: Boolean(payload.random) }
    case 'SET_REALTIME_DATA':
      return { type, command: name, datasets: requireList(payload.datasets, '实时数据集') }
    case 'SET_DATA': {
      const data = payload.data
      if (!data || typeof data !== 'object') throw new Error('SET_DATA 的 data 必须是对象')
      return { type, command: name, data }
    }
    case 'SET_BG_COLOR':
      return { type, command: name, bgColor: requireText(payload.bgColor, '背景色') }
    case 'SET_CHART_TYPE': {
      const chartType = String(payload.chartType ?? '').toUpperCase()
      if (!CHART_TYPE_BY_CODE.has(chartType)) throw new Error(`未知图型：${payload.chartType}`)
      return { type, command: name, chartType, module: CHART_TYPE_BY_CODE.get(chartType).module }
    }
    case 'SET_PLUGINS':
      return { type, command: name, plugins: requireList(payload.plugins, '插件') }
    case 'SET_ALL_OPTIONS':
      // 复位也走该命令号：无 options 即复位。
      return { type, command: name, options: payload.options === undefined ? null : requireObject(payload.options, 'options'), reset: payload.options === undefined }
    case 'SET_SCALES':
      return { type, command: name, scales: requireObject(payload.scales, 'scales') }
    case 'SET_TITLE':
    case 'SET_LINE_STYLE':
    case 'SET_X_AXIS':
    case 'SET_Y_AXIS':
    case 'SET_LEGEND':
    case 'SET_HORIZONTAL_BAR':
    case 'SET_MULTI_Y':
      // 原实现这七个命令号在 switch 中未处理（无分支），此处显式标记为「已识别但未实现」，
      // 避免调用方误以为生效。
      return { type, command: name, supported: false }
    default:
      throw new Error(`未实现的 ReChart 命令：${name}`)
  }
}

function requireDomain(domain) {
  const min = Number(domain?.min)
  const max = Number(domain?.max)
  if (!Number.isFinite(min) || !Number.isFinite(max)) throw new Error('值域必须是 { min, max }')
  return { min, max }
}

function requireList(value, message) {
  if (!Array.isArray(value)) throw new Error(`${message}必须是数组`)
  return value.slice()
}

function requireObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${message}必须是对象`)
  return value
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
