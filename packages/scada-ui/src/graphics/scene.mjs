import { normalizeSymbolConfig } from '../../../canvas-kernel/src/plugin/config.mjs'
import { INDUSTRIAL_SYMBOLS, SYMBOL_STATES, findSymbol, symbolPalette } from './catalog.mjs'
import { validateEventBindings } from './events.mjs'
import { validateShapeInput } from './input.mjs'
import { TEXT_OVERFLOWS, TEXT_WRAPS } from './text-fit.mjs'

export class DrawingError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

const copy = (value) => JSON.parse(JSON.stringify(value))
const fail = (condition, code) => {
  if (condition) {
    throw new DrawingError(code)
  }
}
const identifier = (value) =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, min, max) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const color = (value) => typeof value === 'string' && /^(none|#[0-9a-fA-F]{6})$/.test(value)
export const APPEARANCE_OPERATORS = ['lt', 'lte', 'eq', 'gte', 'gt', 'between']
const ANIMATION_TARGETS = {
  scale: [0.05, 8],
  rotation: [-360, 360],
  x: [-8192, 8192],
  y: [-8192, 8192]
}

export function emptyScene() {
  return {
    version: 1,
    width: 1440,
    height: 900,
    nodes: [],
    connections: [],
    shapes: []
  }
}

export function validateBinding(value) {
  if (value == null) {
    return undefined
  }
  if (value.variableId != null) {
    fail(
      typeof value.variableId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value.variableId),
      'invalidBinding'
    )
    fail(Boolean(value.deviceId || value.key), 'invalidBinding')
  } else {
    fail(
      typeof value.deviceId !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value.deviceId),
      'invalidBinding'
    )
    fail(
      typeof value.key !== 'string' ||
        !value.key.trim() ||
        value.key.length > 100 ||
        /[\u0000-\u001f]/.test(value.key),
      'invalidBinding'
    )
  }
  fail(typeof value.unit !== 'string' || value.unit.length > 24, 'invalidBinding')
  fail(!Number.isInteger(value.decimals) || !finite(value.decimals, 0, 6), 'invalidBinding')
  fail(
    !Number.isInteger(value.maxAgeMillis) || !finite(value.maxAgeMillis, 1000, 3600000),
    'invalidBinding'
  )
  fail(
    typeof value.runningValue !== 'string' ||
      value.runningValue.length > 80 ||
      typeof value.alarmValue !== 'string' ||
      value.alarmValue.length > 80,
    'invalidBinding'
  )
  return {
    ...(value.variableId
      ? { variableId: value.variableId }
      : { deviceId: value.deviceId, key: value.key }),
    unit: value.unit,
    decimals: value.decimals,
    maxAgeMillis: value.maxAgeMillis,
    runningValue: value.runningValue,
    alarmValue: value.alarmValue
  }
}

const CONNECTION_ROUTINGS = ['auto', 'straight', 'orthogonal', 'rounded']

function optionalString(value, max) {
  fail(value !== undefined && (typeof value !== 'string' || value.length > max), 'invalidDocument')
  return value
}

function validateCanvasSettings(value) {
  if (value == null) {
    return undefined
  }
  fail(typeof value !== 'object' || Array.isArray(value), 'invalidDocument')
  const background = optionalString(value.background, 64)
  const showGrid = value.showGrid
  fail(showGrid !== undefined && typeof showGrid !== 'boolean', 'invalidDocument')
  const grid = value.grid
  fail(grid !== undefined && !finite(grid, 0, 200), 'invalidDocument')
  return {
    ...(background !== undefined ? { background } : {}),
    ...(grid !== undefined ? { grid } : {}),
    ...(showGrid !== undefined ? { showGrid } : {})
  }
}

function validateNodeExtras(node) {
  const width = node.width
  const height = node.height
  fail(width !== undefined && !finite(width, 1, 8192), 'invalidGeometry')
  fail(height !== undefined && !finite(height, 1, 8192), 'invalidGeometry')
  fail(node.locked !== undefined && typeof node.locked !== 'boolean', 'invalidDocument')
  fail(node.visible !== undefined && typeof node.visible !== 'boolean', 'invalidDocument')
  fail(
    node.groupId !== undefined &&
      node.groupId !== null &&
      (typeof node.groupId !== 'string' || node.groupId.length > 80),
    'invalidDocument'
  )
  fail(node.zIndex !== undefined && (!Number.isInteger(node.zIndex) || !finite(node.zIndex, -10000, 10000)), 'invalidDocument')
  return {
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(node.locked !== undefined ? { locked: node.locked } : {}),
    ...(node.visible !== undefined ? { visible: node.visible } : {}),
    ...(node.groupId !== undefined ? { groupId: node.groupId } : {}),
    ...(node.zIndex !== undefined ? { zIndex: node.zIndex } : {})
  }
}

function validateConnectionExtras(line) {
  const color = line.color
  fail(color !== undefined && !/^(none|#[0-9a-fA-F]{6})$/.test(color), 'invalidDocument')
  fail(line.width !== undefined && !finite(line.width, 0.5, 20), 'invalidDocument')
  fail(line.dashed !== undefined && typeof line.dashed !== 'boolean', 'invalidDocument')
  fail(line.arrow !== undefined && typeof line.arrow !== 'boolean', 'invalidDocument')
  fail(line.routing !== undefined && !CONNECTION_ROUTINGS.includes(line.routing), 'invalidDocument')
  fail(line.label !== undefined && line.label !== null && (typeof line.label !== 'string' || line.label.length > 200), 'invalidDocument')
  fail(line.zIndex !== undefined && (!Number.isInteger(line.zIndex) || !finite(line.zIndex, -10000, 10000)), 'invalidDocument')
  return {
    ...(color !== undefined ? { color } : {}),
    ...(line.width !== undefined ? { width: line.width } : {}),
    ...(line.dashed !== undefined ? { dashed: line.dashed } : {}),
    ...(line.arrow !== undefined ? { arrow: line.arrow } : {}),
    ...(line.routing !== undefined ? { routing: line.routing } : {}),
    ...(line.label !== undefined ? { label: line.label } : {}),
    ...(line.zIndex !== undefined ? { zIndex: line.zIndex } : {})
  }
}

function drawingEventBindings(value) {
  try {
    return validateEventBindings(value)
  } catch {
    throw new DrawingError('invalidEventBindings')
  }
}

export const SHAPE_KINDS = [
  'rectangle',
  'roundedRectangle',
  'ellipse',
  'sector',
  'line',
  'polyline',
  'polygon',
  'bezier',
  'text'
]

const COMPLEX_SHAPE_DEFAULTS = {
  sector: { width: 160, height: 160, startAngle: -45, endAngle: 135 },
  polygon: {
    points: [
      { x: 80, y: 0 },
      { x: 160, y: 80 },
      { x: 80, y: 120 },
      { x: 0, y: 80 }
    ]
  },
  polyline: {
    fill: 'none',
    points: [
      { x: 0, y: 80 },
      { x: 50, y: 20 },
      { x: 110, y: 70 },
      { x: 160, y: 0 }
    ]
  },
  bezier: {
    fill: 'none',
    points: [
      { x: 0, y: 80 },
      { x: 40, y: 0 },
      { x: 120, y: 0 },
      { x: 160, y: 80 }
    ]
  }
}

function validatePoints(value, minimum, maximum) {
  fail(!Array.isArray(value) || value.length < minimum || value.length > maximum, 'invalidShape')
  return value.map((point) => {
    fail(!point || !finite(point.x, -8192, 8192) || !finite(point.y, -8192, 8192), 'invalidShape')
    return { x: point.x, y: point.y }
  })
}

export function validateShapeAnimations(value) {
  if (value == null) {
    return undefined
  }
  fail(typeof value !== 'object' || Array.isArray(value), 'invalidShapeAnimations')
  fail(
    Object.keys(value).some((key) => !Object.hasOwn(ANIMATION_TARGETS, key)),
    'invalidShapeAnimations'
  )
  const result = {}
  for (const [target, range] of Object.entries(ANIMATION_TARGETS)) {
    const mapping = value[target]
    if (mapping === undefined) {
      continue
    }
    fail(
      !mapping || typeof mapping !== 'object' || Array.isArray(mapping),
      'invalidShapeAnimations'
    )
    const fields = ['inputMin', 'inputMax', 'outputMin', 'outputMax']
    if (target === 'scale') fields.push('axis')
    fail(
      Object.keys(mapping).some((key) => !fields.includes(key)),
      'invalidShapeAnimations'
    )
    fail(
      !finite(mapping.inputMin, -1e12, 1e12) ||
        !finite(mapping.inputMax, -1e12, 1e12) ||
        mapping.inputMax <= mapping.inputMin ||
        !finite(mapping.outputMin, range[0], range[1]) ||
        !finite(mapping.outputMax, range[0], range[1]),
      'invalidShapeAnimations'
    )
    result[target] = {
      inputMin: mapping.inputMin,
      inputMax: mapping.inputMax,
      outputMin: mapping.outputMin,
      outputMax: mapping.outputMax,
      ...(target === 'scale' && mapping.axis !== undefined ? { axis: mapping.axis } : {})
    }
    fail(
      target === 'scale' &&
        mapping.axis !== undefined &&
        !['both', 'x', 'y'].includes(mapping.axis),
      'invalidShapeAnimations'
    )
  }
  fail(Object.keys(result).length === 0, 'invalidShapeAnimations')
  return result
}

const OUTPUT_MODES = ['auto', 'numeric', 'discrete', 'string']
const TEXT_ALIGNMENTS = ['left', 'center', 'right']
const NUMBER_FORMATS = ['decimal', 'scientific', 'hex', 'octal', 'binary']

export function validateShapeOutput(value, fontSize = 8) {
  if (value == null) return undefined
  fail(typeof value !== 'object' || Array.isArray(value), 'invalidShapeOutput')
  const allowed = [
    'mode',
    'alignment',
    'decimals',
    'integerDigits',
    'numberFormat',
    'trueText',
    'falseText',
    'overflow',
    'wrap',
    'autoFit',
    'minFontSize'
  ]
  fail(
    Object.keys(value).some((key) => !allowed.includes(key)),
    'invalidShapeOutput'
  )
  const mode = value.mode ?? 'auto'
  const alignment = value.alignment ?? 'center'
  const decimals = value.decimals ?? 2
  const integerDigits = value.integerDigits ?? 1
  const numberFormat = value.numberFormat ?? 'decimal'
  const trueText = value.trueText ?? '1'
  const falseText = value.falseText ?? '0'
  fail(!OUTPUT_MODES.includes(mode), 'invalidShapeOutput')
  fail(!TEXT_ALIGNMENTS.includes(alignment), 'invalidShapeOutput')
  fail(!Number.isInteger(decimals) || !finite(decimals, 0, 6), 'invalidShapeOutput')
  fail(!Number.isInteger(integerDigits) || !finite(integerDigits, 1, 12), 'invalidShapeOutput')
  fail(!NUMBER_FORMATS.includes(numberFormat), 'invalidShapeOutput')
  fail(typeof trueText !== 'string' || trueText.length > 80, 'invalidShapeOutput')
  fail(typeof falseText !== 'string' || falseText.length > 80, 'invalidShapeOutput')
  fail(mode !== 'numeric' && numberFormat !== 'decimal', 'invalidShapeOutput')
  // 文本溢出与运行期字号适配：只接受白名单，渲染器据此裁剪或缩放，不改设计文档。
  const overflow = value.overflow ?? 'show'
  const wrap = value.wrap ?? 'normal'
  const autoFit = value.autoFit === true
  const minFontSize = value.minFontSize ?? 8
  fail(!TEXT_OVERFLOWS.includes(overflow), 'invalidShapeOutput')
  fail(!TEXT_WRAPS.includes(wrap), 'invalidShapeOutput')
  fail(value.autoFit !== undefined && typeof value.autoFit !== 'boolean', 'invalidShapeOutput')
  fail(!Number.isInteger(minFontSize) || !finite(minFontSize, 6, 256), 'invalidShapeOutput')
  fail(autoFit && minFontSize > fontSize, 'invalidShapeOutput')
  return {
    mode,
    alignment,
    decimals,
    integerDigits,
    numberFormat,
    trueText,
    falseText,
    overflow,
    wrap,
    autoFit,
    minFontSize
  }
}

export function validateAnimationOrigin(value) {
  if (value == null) return undefined
  fail(
    typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some((key) => !['x', 'y'].includes(key)) ||
      !finite(value.x, 0, 1) ||
      !finite(value.y, 0, 1),
    'invalidShapeAnimations'
  )
  return { x: value.x, y: value.y }
}

export function validateAppearanceRules(value) {
  if (value == null) {
    return []
  }
  fail(!Array.isArray(value) || value.length > 16, 'invalidAppearanceRules')
  return value.map((rule) => {
    fail(!rule || !APPEARANCE_OPERATORS.includes(rule.operator), 'invalidAppearanceRules')
    fail(!finite(rule.value, -1e15, 1e15), 'invalidAppearanceRules')
    if (rule.operator === 'between') {
      fail(!finite(rule.value2, -1e15, 1e15) || rule.value2 <= rule.value, 'invalidAppearanceRules')
    }
    fail(rule.fill !== undefined && !color(rule.fill), 'invalidAppearanceRules')
    fail(rule.stroke !== undefined && !color(rule.stroke), 'invalidAppearanceRules')
    fail(rule.hidden !== undefined && typeof rule.hidden !== 'boolean', 'invalidAppearanceRules')
    return {
      operator: rule.operator,
      value: rule.value,
      ...(rule.operator === 'between' ? { value2: rule.value2 } : {}),
      ...(rule.fill !== undefined ? { fill: rule.fill } : {}),
      ...(rule.stroke !== undefined ? { stroke: rule.stroke } : {}),
      ...(rule.hidden !== undefined ? { hidden: rule.hidden } : {})
    }
  })
}

// 基本图形只接收有限几何与纯色样式，禁止把导入对象直接透传给渲染器。
function validateShape(shape) {
  fail(!shape || !identifier(shape.id), 'invalidId')
  fail(!SHAPE_KINDS.includes(shape.kind), 'invalidShape')
  fail(!finite(shape.x, -8192, 8192) || !finite(shape.y, -8192, 8192), 'invalidGeometry')
  const minSize = shape.kind === 'line' ? 0 : 1
  fail(
    !finite(shape.width, minSize, 8192) || !finite(shape.height, minSize, 8192),
    'invalidGeometry'
  )
  fail(shape.width === 0 && shape.height === 0, 'invalidGeometry')
  fail(!finite(shape.scale, 0.25, 8) || !finite(shape.rotation, -360, 360), 'invalidGeometry')
  fail(
    !color(shape.fill) || !color(shape.stroke) || !finite(shape.strokeWidth, 0, 32),
    'invalidShape'
  )
  fail(
    typeof shape.text !== 'string' || shape.text.length > 2000 || !finite(shape.fontSize, 8, 256),
    'invalidShape'
  )
  let geometry = {}
  if (shape.kind === 'sector') {
    fail(
      !finite(shape.startAngle, -360, 360) ||
        !finite(shape.endAngle, -360, 360) ||
        Math.abs(shape.endAngle - shape.startAngle) < 1 ||
        Math.abs(shape.endAngle - shape.startAngle) > 360,
      'invalidShape'
    )
    geometry = { startAngle: shape.startAngle, endAngle: shape.endAngle }
  } else if (shape.kind === 'polygon') {
    geometry = { points: validatePoints(shape.points, 3, 64) }
  } else if (shape.kind === 'polyline') {
    geometry = { points: validatePoints(shape.points, 2, 64) }
  } else if (shape.kind === 'bezier') {
    geometry = { points: validatePoints(shape.points, 4, 4) }
  }
  const eventBindings = drawingEventBindings(shape.eventBindings)
  fail(shape.appearanceRules?.length && !shape.binding, 'invalidAppearanceRules')
  fail(shape.animations && !shape.binding, 'invalidShapeAnimations')
  fail(shape.output && (shape.kind !== 'text' || !shape.binding), 'invalidShapeOutput')
  fail(
    shape.animationOrigin && !shape.animations?.scale && !shape.animations?.rotation,
    'invalidShapeAnimations'
  )
  const {
    id,
    kind,
    x,
    y,
    width,
    height,
    scale,
    rotation,
    fill,
    stroke,
    strokeWidth,
    text,
    fontSize
  } = shape
  return {
    id,
    kind,
    x,
    y,
    width,
    height,
    scale,
    rotation,
    fill,
    stroke,
    strokeWidth,
    text,
    fontSize,
    ...(shape.binding ? { binding: validateBinding(shape.binding) } : {}),
    ...(shape.output ? { output: validateShapeOutput(shape.output, shape.fontSize) } : {}),
    ...(shape.input ? { input: validateShapeInput(shape.input) } : {}),
    ...(eventBindings.length ? { eventBindings } : {}),
    ...(shape.animations ? { animations: validateShapeAnimations(shape.animations) } : {}),
    ...(shape.animationOrigin
      ? { animationOrigin: validateAnimationOrigin(shape.animationOrigin) }
      : {}),
    ...(shape.appearanceRules?.length
      ? { appearanceRules: validateAppearanceRules(shape.appearanceRules) }
      : {}),
    ...geometry
  }
}

export function validateScene(value, catalog = INDUSTRIAL_SYMBOLS) {
  fail(!value || value.version !== 1, 'invalidDocument')
  fail(!finite(value.width, 320, 8192) || !finite(value.height, 240, 8192), 'invalidDocument')
  const canvasSettings = validateCanvasSettings(value.canvas)
  fail(!Array.isArray(value.nodes) || !Array.isArray(value.connections), 'invalidDocument')
  fail(value.nodes.length > 500 || value.connections.length > 1000, 'tooManyObjects')
  fail(value.shapes !== undefined && !Array.isArray(value.shapes), 'invalidDocument')
  fail((value.shapes?.length ?? 0) + value.nodes.length > 500, 'tooManyObjects')
  const ids = new Set()
  for (const node of value.nodes) {
    fail(!node || !identifier(node.id) || ids.has(node.id), 'invalidId')
    fail(!catalog.some((entry) => entry.code === node.symbol), 'unknownSymbol')
    fail(!finite(node.x, -8192, 8192) || !finite(node.y, -8192, 8192), 'invalidGeometry')
    fail(!finite(node.scale, 0.25, 8) || !finite(node.rotation, -360, 360), 'invalidGeometry')
    fail(
      typeof node.label !== 'string' ||
        node.label.length > 100 ||
        !SYMBOL_STATES.includes(node.state),
      'invalidDocument'
    )
    ids.add(node.id)
    validateBinding(node.binding)
    validateNodeExtras(node)
    drawingEventBindings(node.eventBindings)
  }
  for (const line of value.connections) {
    fail(!line || !identifier(line.id) || ids.has(line.id), 'invalidId')
    for (const end of [line.from, line.to]) {
      const node = value.nodes.find((item) => item.id === end?.node)
      fail(!node, 'missingNode')
      fail(
        !findSymbol(node.symbol, catalog).ports.some((port) => port.id === end.port),
        'missingPort'
      )
    }
    fail(line.from.node === line.to.node, 'selfConnection')
    validateConnectionExtras(line)
    ids.add(line.id)
  }
  const shapes = (value.shapes ?? []).map((shape) => {
    const next = validateShape(shape)
    fail(ids.has(next.id), 'invalidId')
    ids.add(next.id)
    return next
  })
  // 只返回已知字段，不把导入数据中的脚本或渲染器参数传给图形引擎。
  return {
    version: 1,
    width: value.width,
    height: value.height,
    ...(canvasSettings ? { canvas: canvasSettings } : {}),
    shapes,
    nodes: value.nodes.map(
      ({ id, symbol, x, y, scale, rotation, label, state, binding, config, eventBindings, width, height, locked, visible, groupId, zIndex }) => ({
        id,
        symbol,
        x,
        y,
        scale,
        rotation,
        label,
        state,
        ...(binding ? { binding: validateBinding(binding) } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(locked !== undefined ? { locked } : {}),
        ...(visible !== undefined ? { visible } : {}),
        ...(groupId !== undefined ? { groupId } : {}),
        ...(zIndex !== undefined ? { zIndex } : {}),
        ...(eventBindings?.length ? { eventBindings: drawingEventBindings(eventBindings) } : {}),
        ...(config !== undefined || Object.keys(normalizeSymbolConfig(symbol)).length
          ? { config: normalizeSymbolConfig(symbol, config) }
          : {})
      })
    ),
    connections: value.connections.map(({ id, from, to, color, width, dashed, arrow, routing, label, zIndex }) => ({
      id,
      from: { node: from.node, port: from.port },
      to: { node: to.node, port: to.port },
      ...(color !== undefined ? { color } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(dashed !== undefined ? { dashed } : {}),
      ...(arrow !== undefined ? { arrow } : {}),
      ...(routing !== undefined ? { routing } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(zIndex !== undefined ? { zIndex } : {})
    }))
  }
}

// 一组绘图操作作为一个事务应用，校验失败时调用方仍保留原场景。
export function applyDrawingCommands(scene, commands, catalog = INDUSTRIAL_SYMBOLS) {
  fail(!Array.isArray(commands) || commands.length > 500, 'invalidCommands')
  const next = copy(validateScene(scene, catalog))
  for (const command of commands) {
    fail(!command || typeof command !== 'object', 'invalidCommands')
    switch (command.op) {
      case 'addShape': {
        next.shapes.push({
          scale: 1,
          rotation: 0,
          width: 160,
          height: 80,
          fill: '#1e3a5f',
          stroke: '#38bdf8',
          strokeWidth: 2,
          text: '',
          fontSize: 24,
          ...(COMPLEX_SHAPE_DEFAULTS[command.shape?.kind] ?? {}),
          ...command.shape
        })
        break
      }
      case 'updateShape': {
        const shape = next.shapes.find((item) => item.id === command.id)
        fail(!shape, 'missingNode')
        fail(
          !command.patch ||
            Object.keys(command.patch).some(
              (key) =>
                ![
                  'x',
                  'y',
                  'width',
                  'height',
                  'scale',
                  'rotation',
                  'fill',
                  'stroke',
                  'strokeWidth',
                  'text',
                  'fontSize',
                  'points',
                  'startAngle',
                  'endAngle',
                  'binding',
                  'appearanceRules',
                  'animations',
                  'animationOrigin',
                  'output',
                  'input',
                  'eventBindings'
                ].includes(key)
            ),
          'invalidCommands'
        )
        Object.assign(shape, command.patch)
        break
      }
      case 'add': {
        next.nodes.push({
          scale: 1,
          rotation: 0,
          label: '',
          state: 'idle',
          ...command.node
        })
        break
      }
      case 'update': {
        const node = next.nodes.find((item) => item.id === command.id)
        fail(!node, 'missingNode')
        fail(
          !command.patch ||
            Object.keys(command.patch).some(
              (key) =>
                ![
                  'x',
                  'y',
                  'scale',
                  'rotation',
                  'label',
                  'state',
                  'binding',
                  'config',
                  'eventBindings',
                  'width',
                  'height',
                  'locked',
                  'visible',
                  'groupId',
                  'zIndex'
                ].includes(key)
            ),
          'invalidCommands'
        )
        Object.assign(node, command.patch)
        break
      }
      case 'remove': {
        fail(
          !next.nodes.some((node) => node.id === command.id) &&
            !next.connections.some((line) => line.id === command.id) &&
            !next.shapes.some((shape) => shape.id === command.id),
          'missingNode'
        )
        next.shapes = next.shapes.filter((shape) => shape.id !== command.id)
        next.nodes = next.nodes.filter((node) => node.id !== command.id)
        next.connections = next.connections.filter(
          (line) =>
            line.id !== command.id && line.from.node !== command.id && line.to.node !== command.id
        )
        break
      }
      case 'connect': {
        next.connections.push({
          id: command.id,
          from: command.from,
          to: command.to,
          ...(command.color !== undefined ? { color: command.color } : {}),
          ...(command.width !== undefined ? { width: command.width } : {}),
          ...(command.dashed !== undefined ? { dashed: command.dashed } : {}),
          ...(command.arrow !== undefined ? { arrow: command.arrow } : {}),
          ...(command.routing !== undefined ? { routing: command.routing } : {}),
          ...(command.label !== undefined ? { label: command.label } : {}),
          ...(command.zIndex !== undefined ? { zIndex: command.zIndex } : {})
        })
        break
      }
      default:
        throw new DrawingError('invalidCommands')
    }
  }
  return validateScene(next, catalog)
}

export function portPosition(scene, endpoint, catalog = INDUSTRIAL_SYMBOLS) {
  const node = scene.nodes.find((item) => item.id === endpoint.node)
  fail(!node, 'missingNode')
  const symbol = findSymbol(node.symbol, catalog)
  const port = symbol.ports.find((item) => item.id === endpoint.port)
  fail(!port, 'missingPort')
  const angle = (node.rotation * Math.PI) / 180
  const scaleX = (node.width ?? symbol.width) / symbol.width
  const scaleY = (node.height ?? symbol.height) / symbol.height
  const localX = port.x * scaleX
  const localY = port.y * scaleY
  return {
    x: node.x + node.scale * (localX * Math.cos(angle) - localY * Math.sin(angle)),
    y: node.y + node.scale * (localX * Math.sin(angle) + localY * Math.cos(angle))
  }
}

const coordinate = (value) => Math.round(value * 1000) / 1000
const pointText = (point) => `${coordinate(point.x)} ${coordinate(point.y)}`

// Leafer 与 SVG 导出共同使用这一条受限路径生成链，避免两套几何结果漂移。
export function shapePath(shape) {
  if (shape.kind === 'line') {
    return `M 0 0 L ${coordinate(shape.width)} ${coordinate(shape.height)}`
  }
  if (shape.kind === 'sector') {
    const center = { x: shape.width / 2, y: shape.height / 2 }
    const radius = { x: shape.width / 2, y: shape.height / 2 }
    const angle = (degrees) => (degrees * Math.PI) / 180
    const edge = (degrees) => ({
      x: center.x + radius.x * Math.cos(angle(degrees)),
      y: center.y + radius.y * Math.sin(angle(degrees))
    })
    const start = edge(shape.startAngle)
    const end = edge(shape.endAngle)
    const sweep = shape.endAngle - shape.startAngle
    return `M ${pointText(center)} L ${pointText(start)} A ${coordinate(radius.x)} ${coordinate(radius.y)} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sweep > 0 ? 1 : 0} ${pointText(end)} Z`
  }
  if (shape.kind === 'polygon' || shape.kind === 'polyline') {
    const [first, ...rest] = shape.points
    return `M ${pointText(first)} ${rest.map((point) => `L ${pointText(point)}`).join(' ')}${shape.kind === 'polygon' ? ' Z' : ''}`
  }
  if (shape.kind === 'bezier') {
    const [start, controlA, controlB, end] = shape.points
    return `M ${pointText(start)} C ${pointText(controlA)} ${pointText(controlB)} ${pointText(end)}`
  }
  throw new DrawingError('invalidShape')
}

export function connectionPath(scene, line, catalog = INDUSTRIAL_SYMBOLS) {
  const a = portPosition(scene, line.from, catalog)
  const b = portPosition(scene, line.to, catalog)
  const middle = (a.x + b.x) / 2
  return `M ${a.x} ${a.y} L ${middle} ${a.y} L ${middle} ${b.y} L ${b.x} ${b.y}`
}

const escapeXml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;'
      })[char]
  )

export function symbolSvgParts(code, state = 'idle', id = 'symbol', catalog = INDUSTRIAL_SYMBOLS) {
  const colors = symbolPalette(state)
  return findSymbol(code, catalog)
    .parts.map((part) => {
      const identity = `data-scada-id="${escapeXml(id + '_' + part.id)}"`
      if (part.image !== undefined) {
        return `<image ${identity} href="${escapeXml(part.image)}" x="${part.x}" y="${part.y}" width="${part.width}" height="${part.height}" preserveAspectRatio="xMidYMid meet"/>`
      }
      if (part.text !== undefined) {
        return `<text ${identity} x="${part.x}" y="${part.y}" text-anchor="middle" font-family="sans-serif" font-size="${part.fontSize}" fill="${colors[part.fill]}">${escapeXml(part.text)}</text>`
      }
      return `<path ${identity} d="${escapeXml(part.d)}" fill="${colors[part.fill]}" stroke="${colors[part.stroke]}" stroke-width="${part.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    })
    .join('')
}

export function exportSymbolSvg(code, state = 'idle', catalog = INDUSTRIAL_SYMBOLS) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${symbolSvgParts(code, state, code, catalog)}</svg>`
}

// 图形标识和文本均转义，导出结果与 Leafer 使用同一几何坐标。
function shapeSvg(shape) {
  const { width: w, height: h } = shape
  const style = `fill="${shape.fill}" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"`
  const parts = {
    rectangle: () => `<rect width="${w}" height="${h}" ${style}/>`,
    roundedRectangle: () =>
      `<rect width="${w}" height="${h}" rx="${Math.min(16, w / 2, h / 2)}" ${style}/>`,
    ellipse: () => `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" ${style}/>`,
    line: () =>
      `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
    sector: () => `<path d="${shapePath(shape)}" ${style}/>`,
    polygon: () => `<path d="${shapePath(shape)}" ${style}/>`,
    polyline: () =>
      `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
    bezier: () =>
      `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
    text: () =>
      `<text y="${shape.fontSize}" font-family="sans-serif" font-size="${shape.fontSize}" xml:space="preserve" fill="${shape.fill}">${escapeXml(shape.text)}</text>`
  }
  return `<g data-scada-id="${shape.id}" transform="translate(${shape.x} ${shape.y}) rotate(${shape.rotation}) scale(${shape.scale})">${parts[shape.kind]()}</g>`
}

export function exportSceneSvg(input, catalog = INDUSTRIAL_SYMBOLS) {
  const scene = validateScene(input, catalog)
  const lines = scene.connections
    .map(
      (line) =>
        `<path data-scada-id="${line.id}" d="${connectionPath(scene, line, catalog)}" fill="none" stroke="#38bdf8" stroke-width="5" stroke-linejoin="round"/>`
    )
    .join('')
  const nodes = scene.nodes
    .map(
      (node) =>
        `<g data-scada-id="${node.id}" transform="translate(${node.x} ${node.y}) rotate(${node.rotation}) scale(${node.scale})">${symbolSvgParts(node.symbol, node.state, node.id, catalog)}<text x="64" y="148" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#d8e7f0">${escapeXml(node.label)}</text></g>`
    )
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}"><rect width="100%" height="100%" fill="#0f1b28"/>${lines}${scene.shapes.map(shapeSvg).join('')}${nodes}</svg>`
}

export function galleryScene(label, catalog = INDUSTRIAL_SYMBOLS) {
  return validateScene(
    {
      ...emptyScene(),
      height: 1100,
      nodes: catalog.map((entry, index) => ({
        id: `symbol-${index + 1}`,
        symbol: entry.code,
        label: label(entry.code),
        state: 'idle',
        x: 70 + (index % 6) * 225,
        y: 70 + Math.floor(index / 6) * 255,
        scale: 1.2,
        rotation: 0
      }))
    },
    catalog
  )
}

// 示例数据只用于展示图形组合，不代表真实设备或实时采样。
export function treatmentExample(label) {
  const nodes = [
    ['raw-water', 'vertical-tank', 80, 325, 1.3, 'idle'],
    ['pump-a', 'centrifugal-pump', 340, 220, 1, 'running'],
    ['pump-b', 'centrifugal-pump', 340, 485, 1, 'idle'],
    ['valve-a', 'control-valve', 535, 236, 0.75, 'running'],
    ['valve-b', 'gate-valve', 535, 501, 0.75, 'idle'],
    ['filter', 'filter', 755, 325, 1.3, 'running'],
    ['flow', 'flow-meter', 995, 350.6, 0.9, 'running'],
    ['clean-water', 'vertical-tank', 1190, 325, 1.3, 'idle'],
    ['pressure', 'pressure-gauge', 780, 110, 0.7, 'idle'],
    ['temperature', 'thermometer', 1220, 100, 0.7, 'idle']
  ].map(([id, symbol, x, y, scale, state]) => ({
    id,
    symbol,
    x,
    y,
    scale,
    state,
    rotation: 0,
    label: label(id)
  }))
  const pairs = [
    ['raw-water', 'pump-a'],
    ['raw-water', 'pump-b'],
    ['pump-a', 'valve-a'],
    ['pump-b', 'valve-b'],
    ['valve-a', 'filter'],
    ['valve-b', 'filter'],
    ['filter', 'flow'],
    ['flow', 'clean-water']
  ]
  return validateScene({
    ...emptyScene(),
    nodes,
    connections: pairs.map(([from, to], index) => ({
      id: `pipe-${index + 1}`,
      from: { node: from, port: 'out' },
      to: { node: to, port: 'in' }
    }))
  })
}
