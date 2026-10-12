// 大屏是项目内的展示编排资产：只保存组件摆放与数据引用，不复制画面与变量定义。
// 本模块是 schema、指令与只读引用的唯一事实源，不接触 DOM、网络、后端或图形引擎。

export const DASHBOARD_VERSION = 1
export const DEFAULT_CANVAS = Object.freeze({ width: 1920, height: 1080, background: '#0a1020', grid: 8 })
export const WIDGET_TYPES = Object.freeze(['SYMBOL', 'SCREEN_REF', 'CHART', 'METRIC', 'TEXT', 'CLOCK'])
export const CHART_KINDS = Object.freeze(['LINE', 'BAR', 'PIE', 'GAUGE', 'RADAR'])
export const RANGES = Object.freeze(['last-15m', 'last-1h', 'last-8h', 'last-24h'])
export const ALIGNMENTS = Object.freeze(['left', 'center', 'right'])
export const MAX_WIDGETS = 300
export const MAX_SOURCES = 8
export const MAX_TEXT = 4000
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
const RESERVED = new Set(['__proto__', 'prototype', 'constructor'])

export class DashboardError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DashboardError'
    this.code = code
  }
}

const fail = (code, message) => {
  throw new DashboardError(code, message)
}

const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** 画布内的位置尺寸：允许负坐标，但必须落在实现范围，宽高必须为正。 */
function normalizeRect(value) {
  if (!Array.isArray(value) || value.length !== 4) fail('dashboard.rect', '组件位置尺寸应为四个数值')
  const rect = value.map((item) => number(item))
  if (rect.some((item) => item === undefined || item < -8192 || item > 8192)) {
    fail('dashboard.rect', '组件位置尺寸超出允许范围')
  }
  if (rect[2] <= 0 || rect[3] <= 0) fail('dashboard.rect', '组件宽高必须为正数')
  return rect
}

function normalizeBinding(value) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) fail('dashboard.binding', '组件绑定应为对象')
  const variableId = value.variableId
  const deviceId = value.deviceId
  if (variableId === undefined && deviceId === undefined) return undefined
  if (variableId !== undefined && (typeof variableId !== 'string' || !ID_PATTERN.test(variableId))) {
    fail('dashboard.binding', '组件绑定的变量标识不合法')
  }
  const maxAgeMillis = number(Number(value.maxAgeMillis)) ?? 30000
  if (variableId === undefined) {
    if (typeof deviceId !== 'string' || !deviceId.trim()) fail('dashboard.binding', '设备绑定缺少设备标识')
    if (typeof value.key !== 'string' || !value.key.trim() || value.key.length > 255) {
      fail('dashboard.binding', '设备绑定缺少点位')
    }
    if (maxAgeMillis < 1000 || maxAgeMillis > 3600000) fail('dashboard.binding', '设备绑定有效时间超出范围')
  }
  return {
    ...(variableId !== undefined ? { variableId } : {}),
    ...(deviceId !== undefined ? { deviceId } : {}),
    ...(value.key !== undefined ? { key: String(value.key) } : {}),
    unit: typeof value.unit === 'string' ? value.unit.slice(0, 16) : '',
    decimals: Math.min(6, Math.max(0, Math.trunc(number(Number(value.decimals)) ?? 0))),
    maxAgeMillis,
    runningValue: typeof value.runningValue === 'string' ? value.runningValue.slice(0, 64) : '',
    alarmValue: typeof value.alarmValue === 'string' ? value.alarmValue.slice(0, 64) : ''
  }
}

function normalizeSources(value) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > MAX_SOURCES) fail('dashboard.sources', '数据源应为不超过 8 项的列表')
  return value.map((source) => {
    if (!source || typeof source !== 'object' || typeof source.variableId !== 'string' || !ID_PATTERN.test(source.variableId)) {
      fail('dashboard.sources', '数据源缺少合法的变量标识')
    }
    return { variableId: source.variableId, label: typeof source.label === 'string' ? source.label.slice(0, 40) : '' }
  })
}

function normalizeWidget(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('dashboard.widget', '组件应为对象')
  const id = value.id
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) fail('dashboard.widget', '组件标识需使用字母、数字、下划线和连字符')
  const type = value.type
  if (!WIDGET_TYPES.includes(type)) fail('dashboard.widget', '组件类型不在允许范围内')
  const widget = { id, type, rect: normalizeRect(value.rect) }
  if (typeof value.label === 'string' && value.label) widget.label = value.label.slice(0, 80)
  const binding = normalizeBinding(value.binding)
  if (binding) widget.binding = binding
  const sources = normalizeSources(value.sources)
  if (sources) widget.sources = sources
  switch (type) {
    case 'SYMBOL':
      if (typeof value.symbol !== 'string' || !value.symbol.trim() || value.symbol.length > 80) {
        fail('dashboard.symbol', '图元组件缺少图元标识')
      }
      widget.symbol = value.symbol
      break
    case 'SCREEN_REF':
      if (typeof value.viewId !== 'string' || !ID_PATTERN.test(value.viewId)) {
        fail('dashboard.screen', '画面引用缺少合法的画面标识')
      }
      widget.viewId = value.viewId
      break
    case 'CHART':
      if (!CHART_KINDS.includes(value.chart)) fail('dashboard.chart', '图表类型不在允许范围内')
      widget.chart = value.chart
      widget.range = RANGES.includes(value.range) ? value.range : 'last-1h'
      break
    case 'TEXT': {
      const text = typeof value.text === 'string' ? value.text : ''
      if (text.length > MAX_TEXT) fail('dashboard.text', '文本组件内容不得超过 4000 个字符')
      widget.text = text
      widget.size = Math.min(200, Math.max(10, Math.trunc(number(Number(value.size)) ?? 16)))
      widget.align = ALIGNMENTS.includes(value.align) ? value.align : 'left'
      break
    }
    case 'CLOCK':
      widget.format = value.format === 'time' ? 'time' : 'datetime'
      break
    default:
      break
  }
  return widget
}

/** 校验并归一化一份大屏文档；未知字段被丢弃，非法结构直接报错。 */
export function validateDashboard(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('dashboard.document', '大屏文档应为对象')
  if (value.version !== DASHBOARD_VERSION) fail('dashboard.version', '大屏协议版本应为 1')
  const canvas = value.canvas ?? {}
  const width = number(Number(canvas.width ?? DEFAULT_CANVAS.width))
  const height = number(Number(canvas.height ?? DEFAULT_CANVAS.height))
  if (width === undefined || height === undefined || width < 320 || width > 8192 || height < 320 || height > 8192) {
    fail('dashboard.canvas', '大屏画布尺寸应在 320 至 8192 之间')
  }
  const gridValue = Math.trunc(number(Number(canvas.grid ?? DEFAULT_CANVAS.grid)) ?? DEFAULT_CANVAS.grid)
  if (gridValue < 1 || gridValue > 64) fail('dashboard.canvas', '栅格应为 1 至 64 的整数')
  const list = value.widgets ?? []
  if (!Array.isArray(list)) fail('dashboard.widgets', '大屏组件列表应为数组')
  if (list.length > MAX_WIDGETS) fail('dashboard.widgets', '一个大屏最多放置 300 个组件')
  const widgets = list.map(normalizeWidget)
  const seen = new Set()
  for (const widget of widgets) {
    if (seen.has(widget.id)) fail('dashboard.widgets', '大屏组件标识重复')
    seen.add(widget.id)
  }
  return {
    version: DASHBOARD_VERSION,
    title: typeof value.title === 'string' ? value.title.slice(0, 80) : '',
    canvas: {
      width: Math.trunc(width),
      height: Math.trunc(height),
      grid: gridValue,
      background: typeof canvas.background === 'string' && canvas.background ? canvas.background.slice(0, 32) : DEFAULT_CANVAS.background
    },
    widgets
  }
}

export function emptyDashboard(options = {}) {
  const canvas = { ...DEFAULT_CANVAS, ...(options.canvas ?? {}) }
  return validateDashboard({
    version: DASHBOARD_VERSION,
    title: options.title ?? '',
    canvas,
    widgets: options.widgets ?? []
  })
}

const nextId = (dashboard) => {
  const used = new Set(dashboard.widgets.map((widget) => widget.id))
  for (let index = 1; index <= MAX_WIDGETS + 1; index++) {
    const id = `w${index}`
    if (!used.has(id)) return id
  }
  return fail('dashboard.widgets', '无法分配组件标识')
}

const DEFAULT_RECT = Object.freeze({
  SYMBOL: [48, 48, 200, 200],
  SCREEN_REF: [48, 48, 900, 420],
  CHART: [48, 48, 600, 320],
  METRIC: [48, 48, 240, 120],
  TEXT: [48, 48, 360, 60],
  CLOCK: [48, 48, 320, 60]
})

/** 生成一个组件；几何与绑定仍经过同一套归一化，不接受未知字段。 */
export function createWidget(type, patch = {}) {
  if (!WIDGET_TYPES.includes(type)) fail('dashboard.widget', '组件类型不在允许范围内')
  const rect = patch.rect ?? DEFAULT_RECT[type]
  const base = { id: patch.id ?? `w-${type.toLowerCase()}-1`, type, rect }
  if (type === 'SYMBOL') base.symbol = patch.symbol ?? 'vertical-tank'
  if (type === 'SCREEN_REF') base.viewId = patch.viewId ?? 'screen'
  if (type === 'CHART') base.chart = patch.chart ?? 'LINE'
  if (type === 'TEXT') base.text = patch.text ?? ''
  return normalizeWidget({ ...base, ...patch, id: base.id, type, rect })
}

/** 整数栅格吸附；缩放只影响显示，不写回文档。 */
export function snapValue(value, grid) {
  const step = Math.trunc(number(Number(grid)) ?? DEFAULT_CANVAS.grid)
  if (step <= 1 || !Number.isFinite(value)) return Math.round(value)
  return Math.round(value / step) * step
}

export function snapRect(rect, grid) {
  const normalized = normalizeRect(rect)
  return [snapValue(normalized[0], grid), snapValue(normalized[1], grid), snapValue(normalized[2], grid), snapValue(normalized[3], grid)]
}

/** 指令整批校验后返回新文档，不修改输入；失败保留旧文档。 */
export function applyDashboardCommands(dashboard, commands) {
  if (!Array.isArray(commands)) fail('dashboard.commands', '指令应为数组')
  const current = validateDashboard(dashboard)
  let widgets = current.widgets.map((widget) => structuredClone(widget))
  let canvas = { ...current.canvas }
  let title = current.title
  for (const command of commands) {
    if (!command || typeof command !== 'object') fail('dashboard.commands', '指令应为对象')
    switch (command.op) {
      case 'canvas': {
        canvas = { ...canvas, ...(command.patch ?? {}) }
        if (typeof command.title === 'string') title = command.title
        break
      }
      case 'add': {
        if (widgets.length >= MAX_WIDGETS) fail('dashboard.widgets', '一个大屏最多放置 300 个组件')
        const widget = normalizeWidget({ ...command.widget, id: command.widget?.id ?? nextId({ ...current, widgets }) })
        if (widgets.some((item) => item.id === widget.id)) fail('dashboard.widgets', '大屏组件标识重复')
        widgets.push(widget)
        break
      }
      case 'update': {
        const index = widgets.findIndex((item) => item.id === command.id)
        if (index < 0) fail('dashboard.widget', '组件不存在')
        widgets[index] = normalizeWidget({ ...widgets[index], ...(command.patch ?? {}), id: widgets[index].id, type: command.patch?.type ?? widgets[index].type })
        break
      }
      case 'rect': {
        const index = widgets.findIndex((item) => item.id === command.id)
        if (index < 0) fail('dashboard.widget', '组件不存在')
        widgets[index] = { ...widgets[index], rect: normalizeRect(command.rect) }
        break
      }
      case 'remove': {
        const remaining = widgets.filter((item) => item.id !== command.id)
        if (remaining.length === widgets.length) fail('dashboard.widget', '组件不存在')
        widgets = remaining
        break
      }
      case 'order': {
        const index = widgets.findIndex((item) => item.id === command.id)
        if (index < 0) fail('dashboard.widget', '组件不存在')
        const [moved] = widgets.splice(index, 1)
        const target = { front: widgets.length, back: 0, forward: Math.min(widgets.length, index + 1), backward: Math.max(0, index - 1) }[command.action]
        if (target === undefined) fail('dashboard.commands', '排序动作不在允许范围内')
        widgets.splice(target, 0, moved)
        break
      }
      default:
        fail('dashboard.commands', `未知大屏指令：${command.op}`)
    }
  }
  return validateDashboard({ version: DASHBOARD_VERSION, title, canvas, widgets })
}

/** 大屏直接引用的项目变量，用于删除授权与影响面提示。 */
export function dashboardVariableIds(dashboard) {
  const ids = new Set()
  for (const widget of dashboard?.widgets ?? []) {
    if (widget.binding?.variableId) ids.add(widget.binding.variableId)
    for (const source of widget.sources ?? []) {
      if (source.variableId) ids.add(source.variableId)
    }
  }
  return [...ids]
}

/** 大屏引用的组态画面，用于提示画面被哪些大屏使用。 */
export function dashboardScreenIds(dashboard) {
  return [...new Set((dashboard?.widgets ?? []).filter((widget) => widget.type === 'SCREEN_REF').map((widget) => widget.viewId))]
}

/** 直接设备绑定，运行态按设备聚合采样。 */
export function dashboardDeviceIds(dashboard) {
  const ids = new Set()
  for (const widget of dashboard?.widgets ?? []) {
    if (!widget.binding?.variableId && widget.binding?.deviceId) ids.add(widget.binding.deviceId)
  }
  return [...ids]
}

/** 内置模板只放结构，不含任何业务位号；绑定由使用者在编辑器里完成。 */
export function dashboardTemplates() {
  const metric = (id, label, rect, unit = '') => ({
    id, type: 'METRIC', rect, label, unit, decimals: 0, binding: undefined
  })
  const widget = (id, type, rect, extra = {}) => ({ id, type, rect, ...extra })
  return [
    {
      id: 'overview',
      name: '运行总览',
      description: '指标行 + 图表 + 工艺流程位',
      dashboard: () => emptyDashboard({
        title: '运行总览',
        widgets: [
          metric('w1', '接入设备', [48, 40, 240, 110], '台'),
          metric('w2', '在线率', [304, 40, 240, 110], '%'),
          metric('w3', '今日产量', [560, 40, 240, 110], 't'),
          metric('w4', '未确认报警', [816, 40, 240, 110], '条'),
          widget('w5', 'CHART', [48, 190, 1000, 400], { chart: 'LINE', range: 'last-1h', sources: [] }),
          widget('w6', 'SCREEN_REF', [1088, 190, 780, 400], { viewId: 'screen' })
        ]
      })
    },
    {
      id: 'process',
      name: '工艺流程',
      description: '以组态图元拼装的主流程画面',
      dashboard: () => emptyDashboard({
        title: '工艺流程监视',
        widgets: [
          widget('w1', 'SYMBOL', [80, 260, 220, 220], { symbol: 'vertical-tank', label: '原水罐' }),
          widget('w2', 'SYMBOL', [400, 300, 180, 180], { symbol: 'centrifugal-pump', label: '给水泵' }),
          widget('w3', 'SYMBOL', [680, 300, 180, 180], { symbol: 'control-valve', label: '出口阀' }),
          widget('w4', 'SYMBOL', [960, 260, 220, 220], { symbol: 'vertical-tank', label: '清水罐' }),
          widget('w5', 'CHART', [1280, 260, 560, 340], { chart: 'GAUGE', range: 'last-15m', sources: [] })
        ]
      })
    }
  ]
}
