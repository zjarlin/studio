// 工业图元采用 128 × 128 的统一坐标；路径同时供画布、缩略图和 SVG 导出消费。
// 图元取色随主题（深色 / 白天）变化，取值与说明在 ../theme/canvas-theme.mjs。
import * as htmlSymbolModule from '../template/html-symbol.mjs'
import {
  SYMBOL_PATH_MAX_LENGTH,
  SYMBOL_SOURCE_MAX_LENGTH,
  symbolLimitLabel
} from '../template/symbol-limits.mjs'
import { normalizeChartSpec } from '../template/chart-symbol.mjs'
const path = (id, d, fill = 'none', stroke = 'outline', strokeWidth = 2) => ({
  id,
  d,
  fill,
  stroke,
  strokeWidth
})
const text = (id, value, x = 64, y = 70) => ({
  id,
  text: value,
  x,
  y,
  fontSize: 19,
  fill: 'outline'
})
const horizontal = [
  { id: 'in', x: 8, y: 64 },
  { id: 'out', x: 120, y: 64 }
]
const fourWay = [...horizontal, { id: 'top', x: 64, y: 8 }, { id: 'bottom', x: 64, y: 120 }]
const flanges = [
  path('inlet', 'M 8 56 H 24 V 72 H 8 M 12 52 V 76'),
  path('outlet', 'M 104 56 H 120 V 72 H 104 M 116 52 V 76')
]
const feet = path('feet', 'M 40 94 V 108 H 30 M 88 94 V 108 H 98 M 24 110 H 104')
const circle = 'M 96 64 A 32 32 0 1 1 32 64 A 32 32 0 1 1 96 64 Z'

const symbol = (code, category, parts, ports = horizontal, signals = ['running', 'alarm']) => ({
  code,
  category,
  width: 128,
  height: 128,
  parts,
  ports,
  signals
})

export const INDUSTRIAL_SYMBOLS = [
  symbol('centrifugal-pump', 'machines', [
    ...flanges,
    path('housing', circle, 'body'),
    feet,
    path('rotor', 'M 48 44 Q 79 39 85 64 Q 76 91 48 84 L 64 64 Z', 'accent', 'accent'),
    path('hub', 'M 71 64 A 7 7 0 1 1 57 64 A 7 7 0 1 1 71 64 Z', 'body')
  ]),
  symbol('gear-pump', 'machines', [
    ...flanges,
    path('housing', 'M 24 34 H 104 V 94 H 24 Z', 'body'),
    feet,
    path(
      'gear-a',
      'M 35 52 L 41 45 L 49 45 L 56 52 L 56 62 L 49 69 L 41 69 L 35 62 Z',
      'accentDim',
      'accent'
    ),
    path(
      'gear-b',
      'M 65 66 L 72 59 L 81 59 L 89 66 L 89 77 L 81 84 L 72 84 L 65 77 Z',
      'accentDim',
      'accent'
    ),
    path('shafts', 'M 41 57 H 50 M 45 53 V 62 M 72 71 H 82 M 77 66 V 77')
  ]),
  symbol(
    'motor',
    'machines',
    [
      path('shaft', 'M 100 56 H 120 V 72 H 100', 'accentDim', 'accent'),
      path('housing', 'M 24 34 H 94 Q 102 34 102 44 V 86 Q 102 96 94 96 H 24 Z', 'body'),
      path('cap', 'M 24 34 Q 10 64 24 96 M 16 44 V 84'),
      feet,
      path('fins', 'M 34 42 V 88 M 42 42 V 88 M 86 42 V 88 M 94 42 V 88', 'none', 'muted'),
      text('name', 'M')
    ],
    [{ id: 'shaft', x: 120, y: 64 }]
  ),
  symbol('fan', 'machines', [
    path('housing', 'M 24 24 H 104 V 104 H 24 Z', 'body'),
    path('ring', 'M 100 64 A 36 36 0 1 1 28 64 A 36 36 0 1 1 100 64 Z'),
    path(
      'blades',
      'M 64 61 C 37 41 50 28 65 35 L 70 57 C 91 37 105 56 91 68 L 71 70 C 83 98 59 104 51 87 L 58 71 C 27 76 24 51 43 49 Z',
      'accentDim',
      'accent'
    ),
    path('hub', 'M 71 64 A 7 7 0 1 1 57 64 A 7 7 0 1 1 71 64 Z', 'accent')
  ]),
  symbol('gate-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('gate', 'M 64 64 V 24 M 44 24 H 84 M 44 20 V 28 M 84 20 V 28', 'none', 'accent', 3)
  ]),
  symbol('control-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('stem', 'M 64 64 V 30', 'none', 'accent'),
    path('actuator', 'M 40 30 A 24 20 0 0 1 88 30 Z', 'accentDim', 'accent')
  ]),
  symbol('check-valve', 'valves', [
    ...flanges,
    path('body', 'M 24 40 H 104 V 88 H 24 Z', 'body'),
    path('gate', 'M 42 44 L 79 81 M 81 45 V 81', 'none', 'accent', 3),
    path('direction', 'M 48 108 H 84 M 76 102 L 84 108 L 76 114', 'none', 'muted')
  ]),
  symbol('solenoid-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('stem', 'M 64 64 V 32'),
    path('solenoid', 'M 49 10 H 79 V 34 H 49 Z M 49 34 L 79 10', 'accentDim', 'accent')
  ]),
  symbol(
    'vertical-tank',
    'vessels',
    [
      path('body', 'M 28 26 C 28 10 100 10 100 26 V 98 C 100 114 28 114 28 98 Z', 'body'),
      path(
        'liquid',
        'M 32 65 Q 48 58 64 65 T 96 65 V 96 C 96 107 32 107 32 96 Z',
        'accentDim',
        'none'
      ),
      path('cap', 'M 28 26 C 28 42 100 42 100 26 M 28 98 C 28 82 100 82 100 98', 'none', 'muted'),
      path('ports', 'M 8 64 H 28 M 100 64 H 120'),
      path(
        'level',
        'M 84 45 H 91 M 84 55 H 91 M 84 65 H 91 M 84 75 H 91 M 84 85 H 91',
        'none',
        'accent'
      )
    ],
    horizontal,
    ['level', 'alarm']
  ),
  symbol(
    'horizontal-tank',
    'vessels',
    [
      path('body', 'M 32 32 H 96 C 126 32 126 96 96 96 H 32 C 2 96 2 32 32 32 Z', 'body'),
      path('liquid', 'M 16 68 H 112 Q 108 92 94 92 H 34 Q 20 92 16 68 Z', 'accentDim', 'none'),
      path('seams', 'M 34 32 C 18 44 18 84 34 96 M 94 32 C 110 44 110 84 94 96', 'none', 'muted'),
      path('feet', 'M 36 96 V 110 H 48 V 96 M 80 96 V 110 H 92 V 96'),
      path('ports', 'M 8 64 H 14 M 114 64 H 120')
    ],
    horizontal,
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'reactor',
    'vessels',
    [
      path('body', 'M 28 40 Q 64 18 100 40 V 94 Q 64 118 28 94 Z', 'body'),
      path('jacket', 'M 22 48 V 98 Q 64 126 106 98 V 48', 'none', 'muted'),
      path('liquid', 'M 32 74 Q 48 68 64 74 T 96 74 V 91 Q 64 112 32 91 Z', 'accentDim', 'none'),
      path('motor', 'M 54 8 H 74 V 28 H 54 Z', 'body', 'accent'),
      path('agitator', 'M 64 28 V 96 M 44 80 L 84 88 M 44 88 L 84 80', 'none', 'accent', 3),
      path('ports', 'M 8 64 H 28 M 100 64 H 120')
    ],
    horizontal,
    ['running', 'temperature', 'level', 'alarm']
  ),
  symbol(
    'pressure-vessel',
    'vessels',
    [
      path('body', 'M 36 36 C 36 6 92 6 92 36 V 94 C 92 118 36 118 36 94 Z', 'body'),
      path('bands', 'M 36 40 H 92 M 36 88 H 92', 'none', 'muted'),
      path('stand', 'M 42 107 V 119 M 86 107 V 119 M 34 120 H 94'),
      path('ports', 'M 8 64 H 36 M 92 64 H 120'),
      text('pressure', 'P')
    ],
    horizontal,
    ['pressure', 'alarm']
  ),
  symbol(
    'filter',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 28 H 104 V 100 H 24 Z', 'body'),
      path(
        'media',
        'M 36 34 L 44 94 L 52 34 L 60 94 L 68 34 L 76 94 L 84 34 L 92 94',
        'none',
        'accent'
      ),
      path('drain', 'M 64 100 V 118 M 55 116 H 73')
    ],
    horizontal,
    ['pressure', 'alarm']
  ),
  symbol(
    'heat-exchanger',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 32 H 104 V 96 H 24 Z', 'body'),
      path('coil', 'M 32 80 L 44 46 L 56 82 L 68 46 L 80 82 L 94 48', 'none', 'accent', 3),
      path('secondary', 'M 44 32 V 10 M 84 96 V 118 M 38 12 H 50 M 78 116 H 90', 'none', 'warm')
    ],
    [...horizontal, { id: 'cold', x: 44, y: 8 }, { id: 'hot', x: 84, y: 120 }],
    ['temperature', 'alarm']
  ),
  symbol(
    'cooling-tower',
    'treatment',
    [
      path('body', 'M 40 24 H 88 Q 78 68 108 104 H 20 Q 50 68 40 24 Z', 'body'),
      path('fill', 'M 38 72 H 90 M 34 80 H 94 M 30 88 H 98', 'none', 'accent'),
      path('fan', 'M 40 24 Q 64 38 88 24 M 64 24 V 12 M 47 13 H 81', 'none', 'accent'),
      path('ports', 'M 8 64 H 38 M 90 64 H 120 M 28 104 V 114 M 100 104 V 114')
    ],
    horizontal,
    ['running', 'temperature', 'alarm']
  ),
  symbol(
    'compressor',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 30 L 104 46 V 82 L 24 98 Z', 'body'),
      path('rotor', 'M 42 50 L 78 64 L 42 78 Z', 'accentDim', 'accent'),
      path('stand', 'M 44 94 V 111 M 84 86 V 111 M 32 112 H 96')
    ],
    horizontal,
    ['running', 'pressure', 'alarm']
  ),
  symbol(
    'pressure-gauge',
    'instruments',
    [
      path('body', 'M 102 54 A 38 38 0 1 1 26 54 A 38 38 0 1 1 102 54 Z', 'body'),
      path('ticks', 'M 38 54 H 43 M 44 34 L 49 39 M 64 26 V 32 M 84 34 L 79 39 M 90 54 H 85'),
      path(
        'needle',
        'M 64 54 L 83 37 M 68 54 A 4 4 0 1 1 60 54 A 4 4 0 1 1 68 54 Z',
        'accent',
        'accent',
        3
      ),
      path('stem', 'M 58 92 V 108 H 70 V 92 M 64 108 V 120'),
      text('name', 'P', 64, 79)
    ],
    [{ id: 'tap', x: 64, y: 120 }],
    ['value', 'alarm']
  ),
  symbol(
    'flow-meter',
    'instruments',
    [
      ...flanges,
      path('body', circle, 'body'),
      text('name', 'F'),
      path('direction', 'M 46 84 H 82 M 74 78 L 82 84 L 74 90', 'none', 'accent'),
      path('transmitter', 'M 50 14 H 78 V 29 H 50 Z M 64 29 V 32', 'accentDim', 'accent')
    ],
    horizontal,
    ['value', 'alarm']
  ),
  symbol(
    'thermometer',
    'instruments',
    [
      path('body', 'M 54 20 A 10 10 0 0 1 74 20 V 79 A 21 21 0 1 1 54 79 Z', 'body'),
      path('mercury', 'M 60 43 H 68 V 87 A 12 12 0 1 1 60 87 Z', 'accent', 'accent'),
      path('scale', 'M 80 24 H 94 M 80 38 H 88 M 80 52 H 94 M 80 66 H 88'),
      path('tap', 'M 64 116 V 120')
    ],
    [{ id: 'tap', x: 64, y: 120 }],
    ['value', 'alarm']
  ),
  symbol(
    'level-gauge',
    'instruments',
    [
      path('body', 'M 42 12 H 86 V 116 H 42 Z', 'body'),
      path('liquid', 'M 48 50 H 80 V 110 H 48 Z', 'accentDim', 'none'),
      path(
        'scale',
        'M 67 22 H 80 M 73 34 H 80 M 67 46 H 80 M 73 58 H 80 M 67 70 H 80 M 73 82 H 80 M 67 94 H 80'
      ),
      path('ports', 'M 24 24 H 42 M 24 104 H 42')
    ],
    [
      { id: 'top', x: 24, y: 24 },
      { id: 'bottom', x: 24, y: 104 }
    ],
    ['value', 'alarm']
  ),
  symbol(
    'pipe-straight',
    'pipes',
    [
      path('body', 'M 8 56 H 120 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 66 59 L 74 64 L 66 69', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78')
    ],
    horizontal,
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-elbow',
    'pipes',
    [
      path('body', 'M 56 8 H 72 V 48 Q 72 56 80 56 H 120 V 72 H 80 Q 56 72 56 48 Z', 'body'),
      path('flow', 'M 64 12 V 48 Q 64 64 80 64 H 116', 'none', 'accent'),
      path('flanges', 'M 50 14 H 78 M 114 50 V 78')
    ],
    [
      { id: 'in', x: 64, y: 8 },
      { id: 'out', x: 120, y: 64 }
    ],
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-tee',
    'pipes',
    [
      path('body', 'M 8 56 H 56 V 8 H 72 V 56 H 120 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 64 64 V 12', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78 M 50 14 H 78')
    ],
    [...horizontal, { id: 'top', x: 64, y: 8 }],
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-cross',
    'pipes',
    [
      path('body', 'M 8 56 H 56 V 8 H 72 V 56 H 120 V 72 H 72 V 120 H 56 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 64 12 V 116', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78 M 50 14 H 78 M 50 114 H 78')
    ],
    fourWay,
    ['flow', 'alarm']
  )
]

export const SYMBOL_CATEGORIES = [
  'machines',
  'valves',
  'vessels',
  'treatment',
  'instruments',
  'pipes'
]
export const SYMBOL_STATES = ['idle', 'running', 'alarm', 'offline']
const paletteKeys = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])
const identifier = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, minimum, maximum) =>
  typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum

/** 项目图元与内置目录共用的严格协议；只允许可序列化的路径、文本和内嵌图片部件。 */
export function validateSymbolDefinition(value) {
  if (!value || !identifier(value.code) || typeof value.category !== 'string' || !value.category.trim() || value.category.length > 40) {
    throw new Error('图元标识或分类无效')
  }
  if (value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80)) {
    throw new Error('图元名称无效')
  }
  if (!finite(value.width, 16, 1024) || !finite(value.height, 16, 1024) || !Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 128) {
    throw new Error('图元尺寸或部件数量无效')
  }
  const partIds = new Set()
  const parts = value.parts.map((part) => {
    if (!part || !identifier(part.id) || partIds.has(part.id)) throw new Error('图元部件标识无效')
    partIds.add(part.id)
    if (part.image !== undefined) {
      const isRaster = /^data:image\/(png|jpeg);base64,/i.test(part.image)
      const isInlineSvg = /^data:image\/svg\+xml;charset=utf-8,/i.test(part.image)
      let unsafeSvg = false
      if (isInlineSvg) {
        try {
          const markup = decodeURIComponent(part.image.slice(part.image.indexOf(',') + 1))
          unsafeSvg = /<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(markup)
        } catch {
          unsafeSvg = true
        }
      }
      if (typeof part.image !== 'string' || (!isRaster && !isInlineSvg) || unsafeSvg || part.image.length > 2 * 1024 * 1024) {
        throw new Error('图片部件只接受内嵌 PNG、JPEG 或 SVG')
      }
      if (![part.x, part.y, part.width, part.height].every((item) => finite(item, 0, 1024)) || part.width === 0 || part.height === 0) {
        throw new Error('图片部件尺寸无效')
      }
      return { id: part.id, image: part.image, x: part.x, y: part.y, width: part.width, height: part.height }
    }
    if (part.text !== undefined) {
      if (typeof part.text !== 'string' || part.text.length > 200 || !finite(part.x, -1024, 1024) || !finite(part.y, -1024, 1024) || !finite(part.fontSize, 1, 256) || !paletteKeys.has(part.fill)) {
        throw new Error('文本部件无效')
      }
      return { id: part.id, text: part.text, x: part.x, y: part.y, fontSize: part.fontSize, fill: part.fill }
    }
    if (typeof part.d !== 'string' || !part.d.trim() || !paletteKeys.has(part.fill) || !paletteKeys.has(part.stroke) || !finite(part.strokeWidth, 0, 32)) {
      throw new Error('路径部件无效')
    }
    // 超长单独报错：一条路径几十万字符是矢量描摹的常态，作者需要知道是「太大」而不是「格式不对」。
    if (part.d.length > SYMBOL_PATH_MAX_LENGTH) {
      throw new Error(`路径部件的数据不能超过 ${symbolLimitLabel(SYMBOL_PATH_MAX_LENGTH)}`)
    }
    return { id: part.id, d: part.d, fill: part.fill, stroke: part.stroke, strokeWidth: part.strokeWidth }
  })
  if (!Array.isArray(value.ports) || value.ports.length > 32 || !Array.isArray(value.signals) || value.signals.length > 32) {
    throw new Error('图元端口或信号无效')
  }
  const ports = value.ports.map((port) => {
    if (!port || !identifier(port.id) || !finite(port.x, 0, value.width) || !finite(port.y, 0, value.height)) throw new Error('图元端口无效')
    return { id: port.id, x: port.x, y: port.y }
  })
  if (new Set(ports.map((port) => port.id)).size !== ports.length || !value.signals.every(identifier) || new Set(value.signals).size !== value.signals.length) {
    throw new Error('图元端口或信号重复')
  }
  const html = value.html !== undefined ? validateSymbolHtml(value.html) : undefined
  const svg = value.svg !== undefined ? validateSymbolSvg(value.svg) : undefined
  const chart = value.chart !== undefined ? normalizeChartSpec(value.chart) : undefined
  if (
    [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].filter(Boolean)
      .length > 1
  ) {
    throw new Error('图元模板、HTML、SVG 与图表只能四选一：同一个图元不要同时写多种配方')
  }
  // 组件图元与上面四种互斥：它画的是宿主组件，其余四种画的是资产里的源码。
  const component = value.component !== undefined ? validateSymbolComponent(value.component) : undefined
  if (component && [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].some(Boolean)) {
    throw new Error('组件图元不能再写模板、HTML、SVG 或图表：外观由宿主组件决定')
  }
  return {
    code: value.code,
    ...(value.name ? { name: value.name } : {}),
    category: value.category,
    width: value.width,
    height: value.height,
    parts,
    ports,
    signals: [...value.signals],
    ...(value.template !== undefined ? { template: validateSymbolTemplate(value.template) } : {}),
    ...(html ? { html } : {}),
    ...(svg ? { svg } : {}),
    ...(chart ? { chart } : {}),
    ...(component ? { component } : {}),
  }
}

/** 组件键：只允许标识符形状，指向宿主在构建期注册的组件，不承载任何源码。 */
const COMPONENT_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
function validateSymbolComponent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元组件声明无效')
  }
  if (Object.keys(value).some((key) => key !== 'key')) {
    throw new Error('图元组件声明包含未支持字段')
  }
  if (typeof value.key !== 'string' || !COMPONENT_KEY.test(value.key)) {
    throw new Error('图元组件键无效：应为字母开头的标识符，指向宿主注册的组件')
  }
  return { key: value.key }
}

const TEMPLATE_PARAMETER_TYPES = new Set(['number', 'string', 'boolean'])

/**
 * 图元的模板声明：源码 + 参数默认值。这里只校验形状，语法与求值仍由
 * template/symbol-template.mjs 负责；两边不各写一份语法规则。
 */
function validateSymbolTemplate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元模板无效')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元模板源码无效')
  }
  if (source.length > SYMBOL_SOURCE_MAX_LENGTH) {
    throw new Error(`图元模板源码不能超过 ${symbolLimitLabel(SYMBOL_SOURCE_MAX_LENGTH)}`)
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元模板参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元模板参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元模板参数类型无效')
    }
    const valid =
      parameter.type === 'number'
        ? typeof parameter.value === 'number' && Number.isFinite(parameter.value)
        : parameter.type === 'boolean'
          ? typeof parameter.value === 'boolean'
          : typeof parameter.value === 'string' && parameter.value.length <= 2000
    if (!valid) throw new Error('图元模板参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  return { source, parameters: normalized }
}

/**
 * HTML 图元：源码 + 参数默认值。安全清洗与求值仍在 template/html-symbol.mjs 里，
 * 这里只校验形状与「源码清洗后不能为空」，不复制一份 HTML 解析规则。
 */
function validateSymbolHtml(value) {
  const { sanitizeHtmlSymbol, HtmlSymbolError, htmlSymbolScriptVariables, HTML_SYMBOL_MAX_SCRIPT } =
    htmlSymbolModule
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 HTML 无效')
  }
  if (Object.keys(value).some((key) => key !== 'source' && key !== 'parameters' && key !== 'script')) {
    throw new Error('图元 HTML 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 HTML 源码无效')
  }
  if (source.length > SYMBOL_SOURCE_MAX_LENGTH) {
    throw new Error(`图元 HTML 源码不能超过 ${symbolLimitLabel(SYMBOL_SOURCE_MAX_LENGTH)}`)
  }
  let cleaned
  try {
    cleaned = sanitizeHtmlSymbol(source)
  } catch (cause) {
    throw new Error(cause instanceof HtmlSymbolError ? cause.detail : cause.message ?? String(cause))
  }
  // 「有可见内容」不只看文本：图片、内联图形与控件（值来自属性）同样能排版出画面。
  const visible =
    cleaned.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '' ||
    /<(?:img|svg|rect|circle|ellipse|line|path|polygon|polyline|text)\b/i.test(cleaned) ||
    /<(?:input|select|textarea|progress|meter|canvas|details)\b/i.test(cleaned)
  if (!visible) {
    throw new Error('图元 HTML 清洗后没有可见内容')
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元 HTML 参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元 HTML 参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元 HTML 参数类型无效')
    }
    const valid =
      parameter.type === 'number'
        ? typeof parameter.value === 'number' && Number.isFinite(parameter.value)
        : parameter.type === 'boolean'
          ? typeof parameter.value === 'boolean'
          : typeof parameter.value === 'string' && parameter.value.length <= 2000
    if (!valid) throw new Error('图元 HTML 参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  const script = value.script
  if (script !== undefined) {
    if (typeof script !== 'string' || script.length > HTML_SYMBOL_MAX_SCRIPT) {
      throw new Error('图元取值脚本无效')
    }
    try {
      htmlSymbolScriptVariables(script)
    } catch (cause) {
      throw new Error(cause instanceof Error ? cause.detail ?? cause.message : String(cause))
    }
  }
  return {
    source,
    parameters: normalized,
    ...(typeof script === 'string' && script.trim() ? { script } : {})
  }
}

/**
 * SVG 图元：只保存「标准 SVG 源码」。真正的解析与取色映射在
 * template/svg-symbol.mjs；这里校验形状与不可执行内容，落库后仍以 parts 绘制。
 */
function validateSymbolSvg(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 SVG 无效')
  }
  if (Object.keys(value).some((key) => key !== 'source')) {
    throw new Error('图元 SVG 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 SVG 源码无效')
  }
  if (source.length > SYMBOL_SOURCE_MAX_LENGTH) {
    throw new Error(`图元 SVG 源码不能超过 ${symbolLimitLabel(SYMBOL_SOURCE_MAX_LENGTH)}`)
  }
  if (/<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(source)) {
    throw new Error('图元 SVG 不能包含脚本、事件、外链资源，也不接受外链图片')
  }
  return { source }
}

export { symbolPalette } from '../theme/canvas-theme.mjs'

export function findSymbol(code, catalog = INDUSTRIAL_SYMBOLS) {
  const entry = catalog.find((item) => item.code === code)
  if (!entry) {
    throw new Error('Unknown symbol: ' + code)
  }
  return entry
}
