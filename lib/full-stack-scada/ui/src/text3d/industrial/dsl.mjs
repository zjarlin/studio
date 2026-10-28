// 工业工艺三维场景 DSL（v1）：用设备、端口、介质和工艺管线描述厂区，
// 而不是让模型直接输出三角网格。此文件只做协议定义与校验，不依赖 Three.js。
export const DSL_NAME = 'industrial-scene'
export const DSL_VERSION = 1
export const MAX_EQUIPMENT = 200
export const MAX_PIPELINES = 400
export const MAX_PORTS_PER_EQUIPMENT = 24
export const MAX_POINTS_PER_ROUTE = 64
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024

// 设备族：新增类型必须同时实现 compile.mjs 的几何构造器并补测试。
export const EQUIPMENT_TYPES = [
  'basin', // 矩形池体（调节池、生化池、接触池）
  'circular-basin', // 圆形池体（沉淀池）
  'tank', // 立式储罐、加药罐
  'pump', // 泵组
  'blower', // 鼓风机
  'mixer', // 搅拌器
  'scraper', // 刮泥机
  'valve' // 阀门
]

// 界面方向约定：设备中心为 position，端口 at 是设备局部坐标，随 rotation 绕 Y 轴旋转。
export const PORT_DIRECTIONS = ['in', 'out', 'both']

const TYPE_SET = new Set(EQUIPMENT_TYPES)
const DIRECTION_SET = new Set(PORT_DIRECTIONS)
const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const BINDING_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const EQUIPMENT_KEYS = ['id', 'type', 'label', 'tag', 'position', 'rotation', 'size', 'color', 'params', 'ports', 'binding']
const PORT_KEYS = ['id', 'medium', 'direction', 'at', 'diameter']
const PIPELINE_KEYS = ['id', 'medium', 'label', 'diameter', 'from', 'to', 'waypoints', 'rack']
const ENDPOINT_KEYS = ['equipment', 'port']
const DOCUMENT_KEYS = ['dsl', 'version', 'name', 'site', 'levels', 'media', 'equipment', 'pipelines']
const BINDING_KEYS = ['level', 'running', 'state']
const DEFAULT_COLORS = {
  basin: '#9aa7b4',
  'circular-basin': '#9aa7b4',
  tank: '#c9b458',
  pump: '#e2e8f0',
  blower: '#7f8c9b',
  mixer: '#7f8c9b',
  scraper: '#6fb3c8',
  valve: '#e2e8f0'
}

// 类型专属参数白名单：未知参数直接报错，避免模型写入渲染指令。
const PARAM_RULES = {
  basin: { fill: [0, 1], wall: [0.05, 1], partitions: [0, 4] },
  'circular-basin': { fill: [0, 1], wall: [0.05, 1] },
  tank: { fill: [0, 1], wall: [0.02, 0.5] },
  pump: {},
  blower: {},
  mixer: { blades: [2, 6] },
  scraper: {},
  valve: {}
}
// 字符串参数：不需要上下限，单独列出。
const PARAM_STRINGS = { waterColor: true }
// 布尔参数不需要上下限，单独列出。
const PARAM_FLAGS = {
  basin: [],
  'circular-basin': ['bridge', 'scraper'],
  tank: [],
  pump: [],
  blower: [],
  mixer: [],
  scraper: [],
  valve: ['wheel']
}

export class IndustrialSceneError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

function requireValue(condition, code, detail) {
  if (!condition) {
    throw new IndustrialSceneError(code, detail)
  }
}

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const finite = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
const vec = (value, low, high) => Array.isArray(value) && value.length === 3 && value.every((n) => finite(n, low, high))
const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f]/.test(value)
const sameKeys = (value, allowed) => Object.keys(value).every((key) => allowed.includes(key))

// 校验设备参数：数值参数检查范围，布尔参数检查类型，未知字段拒绝。
function validateParams(type, params, detail) {
  const value = params ?? {}
  requireValue(record(value), 'params', detail)
  const numeric = PARAM_RULES[type]
  const flags = PARAM_FLAGS[type]
  requireValue(sameKeys(value, [...Object.keys(numeric), ...flags, ...(PARAM_STRINGS[type] ?? [])]), 'params', detail)
  for (const [key, [low, high]] of Object.entries(numeric)) {
    if (value[key] === undefined) {
      continue
    }
    requireValue(finite(value[key], low, high), 'params', `${detail}.${key}`)
  }
  for (const key of flags) {
    if (value[key] === undefined) {
      continue
    }
    requireValue(typeof value[key] === 'boolean', 'params', `${detail}.${key}`)
  }
  if (type === 'basin' && value.partitions !== undefined) {
    requireValue(Number.isInteger(value.partitions), 'params', `${detail}.partitions`)
  }
  if (type === 'mixer' && value.blades !== undefined) {
    requireValue(Number.isInteger(value.blades), 'params', `${detail}.blades`)
  }
  if (value.waterColor !== undefined) {
    requireValue(typeof value.waterColor === 'string' && COLOR_PATTERN.test(value.waterColor), 'params', `${detail}.waterColor`)
  }
  return { ...value }
}

function validateMedia(media) {
  requireValue(Array.isArray(media) && media.length > 0 && media.length <= 32, 'media')
  const ids = new Set()
  return media.map((item) => {
    requireValue(record(item) && sameKeys(item, ['id', 'name', 'color']), 'media')
    requireValue(typeof item.id === 'string' && ID_PATTERN.test(item.id) && !ids.has(item.id), 'media', item.id)
    requireValue(text(item.name, 40), 'media', item.id)
    requireValue(typeof item.color === 'string' && COLOR_PATTERN.test(item.color), 'media', item.id)
    ids.add(item.id)
    return { id: item.id, name: item.name, color: item.color }
  })
}

function validateLevels(levels) {
  const value = levels ?? []
  requireValue(Array.isArray(value) && value.length <= 16, 'levels')
  const ids = new Set()
  return value.map((item) => {
    requireValue(record(item) && sameKeys(item, ['id', 'name', 'elevation']), 'levels')
    requireValue(typeof item.id === 'string' && ID_PATTERN.test(item.id) && !ids.has(item.id), 'levels', item.id)
    requireValue(text(item.name, 40) && finite(item.elevation, -100, 500), 'levels', item.id)
    ids.add(item.id)
    return { id: item.id, name: item.name, elevation: item.elevation }
  })
}

function validateSite(site) {
  const value = site ?? { width: 60, depth: 40 }
  requireValue(record(value) && sameKeys(value, ['width', 'depth', 'grid']), 'site')
  requireValue(finite(value.width, 1, 1000) && finite(value.depth, 1, 1000), 'site')
  requireValue(value.grid === undefined || typeof value.grid === 'boolean', 'site', 'grid')
  return { width: value.width, depth: value.depth, grid: value.grid ?? true }
}

function validatePort(port, mediumIds, equipmentId) {
  const detail = `${equipmentId}.${port?.id ?? ''}`
  requireValue(record(port) && sameKeys(port, PORT_KEYS), 'port', detail)
  requireValue(typeof port.id === 'string' && ID_PATTERN.test(port.id), 'port', detail)
  requireValue(mediumIds.has(port.medium), 'port', `${detail}.medium`)
  requireValue(DIRECTION_SET.has(port.direction), 'port', `${detail}.direction`)
  requireValue(vec(port.at, -500, 500), 'port', `${detail}.at`)
  requireValue(finite(port.diameter, 0.01, 5), 'port', `${detail}.diameter`)
  return { id: port.id, medium: port.medium, direction: port.direction, at: [...port.at], diameter: port.diameter }
}

function validateEquipment(item, mediumIds, seen) {
  requireValue(record(item) && sameKeys(item, EQUIPMENT_KEYS), 'equipment')
  const detail = String(item?.id ?? '')
  requireValue(typeof item.id === 'string' && ID_PATTERN.test(item.id) && !seen.has(item.id), 'equipment', detail)
  requireValue(TYPE_SET.has(item.type), 'equipment', `${detail}.type`)
  requireValue(text(item.label, 100) && text(item.tag, 120), 'equipment', detail)
  requireValue(vec(item.position, -1000, 1000) && finite(item.rotation, -360, 360), 'equipment', detail)
  requireValue(vec(item.size, 0.05, 200), 'equipment', detail)
  const color = item.color ?? DEFAULT_COLORS[item.type]
  requireValue(typeof color === 'string' && COLOR_PATTERN.test(color), 'equipment', `${detail}.color`)
  const params = validateParams(item.type, item.params, detail)
  requireValue(Array.isArray(item.ports) && item.ports.length <= MAX_PORTS_PER_EQUIPMENT, 'equipment', `${detail}.ports`)
  const portIds = new Set()
  const ports = item.ports.map((port) => {
    const value = validatePort(port, mediumIds, detail)
    requireValue(!portIds.has(value.id), 'port', `${detail}.${value.id}`)
    portIds.add(value.id)
    return value
  })
  const binding = item.binding ?? {}
  requireValue(record(binding) && sameKeys(binding, BINDING_KEYS), 'equipment', `${detail}.binding`)
  for (const [key, value] of Object.entries(binding)) {
    requireValue(typeof value === 'string' && BINDING_PATTERN.test(value), 'equipment', `${detail}.binding.${key}`)
  }
  seen.add(item.id)
  return {
    id: item.id,
    type: item.type,
    label: item.label,
    tag: item.tag,
    position: [...item.position],
    rotation: item.rotation,
    size: [...item.size],
    color,
    params,
    ports,
    binding: { ...binding }
  }
}

function validateEndpoint(value, equipmentById, detail) {
  requireValue(record(value) && sameKeys(value, ENDPOINT_KEYS), 'pipeline', detail)
  const equipment = equipmentById.get(value.equipment)
  requireValue(equipment !== undefined, 'pipeline', `${detail}.equipment`)
  const port = equipment.ports.find((item) => item.id === value.port)
  requireValue(port !== undefined, 'pipeline', `${detail}.port`)
  return { equipment: value.equipment, port: value.port, portDefinition: port, equipmentDefinition: equipment }
}

function validatePipeline(item, equipmentById, seen, index) {
  requireValue(record(item) && sameKeys(item, PIPELINE_KEYS), 'pipeline')
  const detail = String(item?.id ?? `#${index}`)
  requireValue(typeof item.id === 'string' && ID_PATTERN.test(item.id) && !seen.has(item.id), 'pipeline', detail)
  requireValue(text(item.label ?? '', 100) && finite(item.diameter, 0.01, 5), 'pipeline', detail)
  const from = validateEndpoint(item.from, equipmentById, `${detail}.from`)
  const to = validateEndpoint(item.to, equipmentById, `${detail}.to`)
  // 端口方向与介质必须匹配，避免出现工艺上讲不通的连接。
  requireValue(from.portDefinition.direction === 'out' || from.portDefinition.direction === 'both', 'pipeline', `${detail}.from.direction`)
  requireValue(to.portDefinition.direction === 'in' || to.portDefinition.direction === 'both', 'pipeline', `${detail}.to.direction`)
  requireValue(from.portDefinition.medium === item.medium, 'pipeline', `${detail}.medium`)
  requireValue(to.portDefinition.medium === item.medium, 'pipeline', `${detail}.medium`)
  requireValue(!(from.equipment === to.equipment && from.port === to.port), 'pipeline', `${detail}.loop`)
  const waypoints = item.waypoints ?? []
  requireValue(Array.isArray(waypoints) && waypoints.length <= MAX_POINTS_PER_ROUTE, 'pipeline', `${detail}.waypoints`)
  for (const point of waypoints) {
    requireValue(vec(point, -2000, 2000), 'pipeline', `${detail}.waypoints`)
  }
  requireValue(item.rack === undefined || finite(item.rack, -100, 200), 'pipeline', `${detail}.rack`)
  seen.add(item.id)
  return {
    id: item.id,
    medium: item.medium,
    label: item.label ?? '',
    diameter: item.diameter,
    from: { equipment: from.equipment, port: from.port },
    to: { equipment: to.equipment, port: to.port },
    waypoints: waypoints.map((point) => [...point]),
    rack: item.rack
  }
}

// 编辑草稿允许空设备（新建场景），模型输出与 CLI 默认仍要求至少一台设备。
export function validateIndustrialScene(value, options = {}) {
  requireValue(record(value) && sameKeys(value, DOCUMENT_KEYS), 'document')
  requireValue(value.dsl === DSL_NAME && value.version === DSL_VERSION, 'document')
  requireValue(text(value.name, 100) && value.name.trim().length > 0, 'name')
  const site = validateSite(value.site)
  const levels = validateLevels(value.levels)
  const media = validateMedia(value.media)
  const mediumIds = new Set(media.map((item) => item.id))
  const allowEmpty = options.allowEmpty === true
  requireValue(
    Array.isArray(value.equipment) &&
      (allowEmpty || value.equipment.length > 0) &&
      value.equipment.length <= MAX_EQUIPMENT,
    'limit'
  )
  const equipmentIds = new Set()
  const equipment = value.equipment.map((item) => validateEquipment(item, mediumIds, equipmentIds))
  const equipmentById = new Map(equipment.map((item) => [item.id, item]))
  // 设备占地必须落在厂区地面内，避免生成悬空或越界的“厂区”。
  for (const item of equipment) {
    const reach = Math.max(...item.size) / 2
    requireValue(
      Math.abs(item.position[0]) + reach <= site.width / 2 + 0.001 && Math.abs(item.position[2]) + reach <= site.depth / 2 + 0.001,
      'site',
      item.id
    )
  }
  requireValue(Array.isArray(value.pipelines) && value.pipelines.length <= MAX_PIPELINES, 'limit')
  const pipelineIds = new Set()
  const pipelines = value.pipelines.map((item, index) => validatePipeline(item, equipmentById, pipelineIds, index))
  return { dsl: DSL_NAME, version: DSL_VERSION, name: value.name, site, levels, media, equipment, pipelines }
}

export function parseIndustrialScene(source, options = {}) {
  requireValue(typeof source === 'string' && new TextEncoder().encode(source).length <= MAX_DOCUMENT_BYTES, 'limit')
  let value
  try {
    value = JSON.parse(source)
  } catch {
    throw new IndustrialSceneError('json')
  }
  return validateIndustrialScene(value, options)
}

// 端口世界坐标：设备局部坐标先按 rotation 绕 Y 轴旋转，再叠加设备中心。
export function portWorldPosition(equipment, portId) {
  const port = equipment.ports.find((item) => item.id === portId)
  if (!port) {
    throw new IndustrialSceneError('port', `${equipment.id}.${portId}`)
  }
  const radians = equipment.rotation * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const [x, y, z] = port.at
  return [
    equipment.position[0] + x * cos + z * sin,
    equipment.position[1] + y,
    equipment.position[2] - x * sin + z * cos
  ]
}

export const GENERATION_INSTRUCTIONS = `你是工业水处理厂三维组态建模助手。根据用户描述生成完整的工艺场景 DSL JSON，只输出符合 Schema 的数据。禁止输出代码、URL、外部资源、渲染参数或 shell 指令。
坐标单位为米，Y 轴向上。site 是厂区地面尺寸。equipment 是设备，position 是设备中心的世界坐标，rotation 是绕 Y 轴的度数，size 是宽、高、深。
端口 at 是设备局部坐标：池体裁剪口一般在池壁顶端，泵口在泵体进出侧，罐口在罐体上下封头。端口必须声明介质 medium、方向 direction（in/out/both）和管径 diameter。
pipelines 用 from/to 的 {equipment, port} 连接端口，介质必须与两端端口一致，方向必须是出→入。waypoints 只写必要的折点（绝对坐标）；不写时系统按 rack 高度自动生成上翻横管。
rack 是管廊标高（绝对 Y），默认取两端端口较高者再加 1.5 米。
设备类型：basin 矩形池（params: fill/wall/partitions/waterColor）、circular-basin 圆池（fill/wall/bridge/scraper/waterColor）、tank 立式罐（fill/wall/waterColor）、pump 泵、blower 鼓风机、mixer 搅拌器（blades）、scraper 刮泥机、valve 阀门（wheel）。
media 声明介质与颜色，例如进水、污水、污泥、空气、加药。颜色使用六位十六进制。
tag 只保存用户明确给出的位号，否则留空。binding 只保存用户明确给出的变量标识，不得虚构实时数据或采样值。
布局要求：池体沿工艺流向排列，泵组和风机放在池体一侧的运行通道旁，管线走池顶或管廊上方，避免穿过池体内部。设备之间不得重叠。
保持所有尺寸和坐标有限、比例合理。若提供 currentScene，在其基础上执行用户修改并返回完整结果，保留无关设备与管线。`

// 结构化输出 Schema：字段与 validateIndustrialScene 一一对应。
const idSchema = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }
const pointSchema = { type: 'array', items: { type: 'number', minimum: -2000, maximum: 2000 }, minItems: 3, maxItems: 3 }
const sizeSchema = { type: 'array', items: { type: 'number', minimum: 0.01, maximum: 200 }, minItems: 3, maxItems: 3 }
const portSchema = {
  type: 'object',
  additionalProperties: false,
  required: PORT_KEYS,
  properties: {
    id: idSchema,
    medium: idSchema,
    direction: { type: 'string', enum: PORT_DIRECTIONS },
    at: pointSchema,
    diameter: { type: 'number', minimum: 0.01, maximum: 5 }
  }
}
const equipmentSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'type', 'label', 'position', 'rotation', 'size', 'ports'],
  properties: {
    id: idSchema,
    type: { type: 'string', enum: EQUIPMENT_TYPES },
    label: { type: 'string', maxLength: 100 },
    tag: { type: 'string', maxLength: 120 },
    position: pointSchema,
    rotation: { type: 'number', minimum: -360, maximum: 360 },
    size: sizeSchema,
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    params: { type: 'object' },
    ports: { type: 'array', maxItems: MAX_PORTS_PER_EQUIPMENT, items: portSchema },
    binding: { type: 'object' }
  }
}
const endpointSchema = {
  type: 'object',
  additionalProperties: false,
  required: ENDPOINT_KEYS,
  properties: { equipment: idSchema, port: idSchema }
}
const pipelineSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'medium', 'diameter', 'from', 'to'],
  properties: {
    id: idSchema,
    medium: idSchema,
    label: { type: 'string', maxLength: 100 },
    diameter: { type: 'number', minimum: 0.01, maximum: 5 },
    from: endpointSchema,
    to: endpointSchema,
    waypoints: { type: 'array', maxItems: MAX_POINTS_PER_ROUTE, items: pointSchema },
    rack: { type: 'number', minimum: -100, maximum: 200 }
  }
}

export const INDUSTRIAL_SCENE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['dsl', 'version', 'name', 'site', 'media', 'equipment', 'pipelines'],
  properties: {
    dsl: { type: 'string', enum: [DSL_NAME] },
    version: { type: 'integer', enum: [DSL_VERSION] },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    site: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'depth'],
      properties: {
        width: { type: 'number', minimum: 1, maximum: 1000 },
        depth: { type: 'number', minimum: 1, maximum: 1000 },
        grid: { type: 'boolean' }
      }
    },
    levels: {
      type: 'array',
      maxItems: 16,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'elevation'],
        properties: { id: idSchema, name: { type: 'string', maxLength: 40 }, elevation: { type: 'number', minimum: -100, maximum: 500 } }
      }
    },
    media: {
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'color'],
        properties: { id: idSchema, name: { type: 'string', maxLength: 40 }, color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } }
      }
    },
    equipment: { type: 'array', minItems: 1, maxItems: MAX_EQUIPMENT, items: equipmentSchema },
    pipelines: { type: 'array', maxItems: MAX_PIPELINES, items: pipelineSchema }
  }
}

export function emptyIndustrialScene() {
  return {
    dsl: DSL_NAME,
    version: DSL_VERSION,
    name: 'Industrial scene',
    site: { width: 40, depth: 30, grid: true },
    levels: [],
    media: [{ id: 'water', name: '水', color: '#2f7fb5' }],
    equipment: [],
    pipelines: []
  }
}

// 示例对齐参考图：调节池 → 水解酸化池 → 缺氧池 → 好氧池 → 二沉池 → 接触池，
// 另有加药罐、提升泵、回流泵、剩余污泥泵、曝气风机和搅拌器。
export function exampleIndustrialScene() {
  const builder = exampleBuilder()
  const value = builder.build()
  return validateIndustrialScene(value)
}

function exampleBuilder() {
  const media = [
    { id: 'influent', name: '进水', color: '#1f6fb2' },
    { id: 'sewage', name: '污水', color: '#1e88b8' },
    { id: 'sludge', name: '污泥', color: '#8c5a2b' },
    { id: 'air', name: '空气', color: '#c9a227' },
    { id: 'chemical', name: '加药', color: '#7c3aed' }
  ]
  const equipment = []
  const pipelines = []

  // 池体统一使用池壁顶端为溢流口，顶部标高等同于 size[1] 的高度中心。
  const basin = (id, label, tag, position, size, params, medium = 'sewage', extraPorts = []) => {
    const height = size[1]
    const [width, , depth] = size
    const ports = [
      { id: 'inlet', medium, direction: 'in', at: [-width / 2, height / 2, 0], diameter: 0.5 },
      { id: 'outlet', medium, direction: 'out', at: [width / 2, height / 2, 0], diameter: 0.5 },
      ...extraPorts
    ]
    equipment.push({ id, type: 'basin', label, tag, position, rotation: 0, size, color: '#a9b6c3', params, ports })
    return id
  }

  const tank = (id, label, tag, position, size, medium = 'chemical') => {
    const height = size[1]
    const ports = [
      { id: 'inlet', medium, direction: 'in', at: [0, height / 2, 0], diameter: 0.15 },
      { id: 'outlet', medium, direction: 'out', at: [size[0] * 0.3, -height / 2 + 0.4, 0], diameter: 0.15 }
    ]
    equipment.push({ id, type: 'tank', label, tag, position, rotation: 0, size, color: '#c9b458', params: { fill: 0.75 }, ports })
    return id
  }

  const pump = (id, label, tag, position, rotation, medium = 'sewage') => {
    const ports = [
      { id: 'suction', medium, direction: 'in', at: [-1, 0.2, 0], diameter: 0.3 },
      { id: 'discharge', medium, direction: 'out', at: [1, 0.6, 0], diameter: 0.3 }
    ]
    equipment.push({ id, type: 'pump', label, tag, position, rotation, size: [2.2, 1.2, 1.2], color: '#cbd5e1', params: {}, ports })
    return id
  }

  // 六段主工艺池体沿 X 轴排列，模拟参考图中的池组。
  const adjustment = basin('tk101', 'TK101 调节池', 'TK101', [-18, 2.5, 0], [9, 5, 8], { fill: 0.7, wall: 0.35, partitions: 0 })
  const hydrolysis = basin('tk102', 'TK102 水解酸化池', 'TK102', [-8, 2.5, 0], [9, 5, 8], { fill: 0.8, wall: 0.35, partitions: 1 }, 'sewage', [
    { id: 'chemical-inlet', medium: 'chemical', direction: 'in', at: [0, 2.5, -4], diameter: 0.12 }
  ])
  const anoxic = basin('tk103', 'TK103 缺氧池', 'TK103', [2, 2.5, 0], [9, 5, 8], { fill: 0.8, wall: 0.35, partitions: 1 }, 'sewage', [
    { id: 'sludge-return', medium: 'sludge', direction: 'in', at: [0, 2.5, -4], diameter: 0.25 }
  ])
  const aerobic = basin('tk104', 'TK104 好氧池', 'TK104', [12, 2.5, 0], [9, 5, 8], { fill: 0.8, wall: 0.35, partitions: 1 }, 'sewage', [
    { id: 'air-inlet', medium: 'air', direction: 'in', at: [0, 2.5, -4], diameter: 0.3 }
  ])
  const contact = basin('tk106', 'TK106 接触处理池', 'TK106', [12, 2.2, 18], [9, 4.4, 8], { fill: 0.65, wall: 0.35, partitions: 1 })

  // 二沉池为圆池，带中心刮泥机。
  equipment.push({
    id: 'tk105',
    type: 'circular-basin',
    label: 'TK105 二沉池',
    tag: 'TK105',
    position: [24, 2.6, 4],
    rotation: 0,
    size: [12, 5.2, 12],
    color: '#b7c2cc',
    params: { fill: 0.85, wall: 0.4, bridge: true, scraper: true },
    ports: [
      { id: 'inlet', medium: 'sewage', direction: 'in', at: [-6, 1.2, 0], diameter: 0.5 },
      { id: 'outlet', medium: 'sewage', direction: 'out', at: [0, 2.6, 6], diameter: 0.5 },
      { id: 'sludge', medium: 'sludge', direction: 'out', at: [0, -2.2, 0], diameter: 0.2 }
    ]
  })

  tank('d101', 'D101 加药罐 A', 'D101', [-18, 2.6, 9], [2.6, 3.6, 2.6])
  tank('d102', 'D102 加药罐 B', 'D102', [-14, 2.6, 9], [2.6, 3.6, 2.6])

  const pumpA = pump('p101a', 'P101A 提升泵 A', 'P101A', [-22, 0.6, 6], 0)
  const pumpB = pump('p101b', 'P101B 提升泵 B', 'P101B', [-22, 0.6, 9], 0)
  const returnA = pump('p203a', 'P203A 污泥回流泵 A', 'P203A', [-6, 0.6, 9], 0, 'sludge')
  const returnB = pump('p203b', 'P203B 污泥回流泵 B', 'P203B', [-3, 0.6, 9], 0, 'sludge')
  const internal = pump('p202', 'P202 混合液内回流泵', 'P202', [6, 0.6, 9], 0)
  const waste = pump('p301', 'P301 剩余污泥泵', 'P301', [24, 0.6, 14], 0, 'sludge')

  // 搅拌器与曝气风机作为附属设备，端口只承载空气或机械连接。
  equipment.push({
    id: 'm101',
    type: 'mixer',
    label: 'M101 搅拌器',
    tag: 'M101',
    position: [-18, 6.5, -2],
    rotation: 0,
    size: [0.8, 3, 0.8],
    color: '#8b98a5',
    params: { blades: 3 },
    ports: []
  })
  equipment.push({
    id: 'b101a',
    type: 'blower',
    label: 'B101A 罗茨鼓风机 A',
    tag: 'B101A',
    position: [8, 1, 12],
    rotation: 0,
    size: [2.4, 1.8, 1.4],
    color: '#7f8c9b',
    params: {},
    ports: [{ id: 'outlet', medium: 'air', direction: 'out', at: [1.2, 0.6, 0], diameter: 0.4 }]
  })
  equipment.push({
    id: 'b101b',
    type: 'blower',
    label: 'B101B 罗茨鼓风机 B',
    tag: 'B101B',
    position: [11, 1, 12],
    rotation: 0,
    size: [2.4, 1.8, 1.4],
    color: '#7f8c9b',
    params: {},
    ports: [{ id: 'outlet', medium: 'air', direction: 'out', at: [1.2, 0.6, 0], diameter: 0.4 }]
  })

  const main = (id, from, fromPort, to, toPort, rack) => {
    pipelines.push({
      id,
      medium: 'sewage',
      label: `${from} → ${to}`,
      diameter: 0.4,
      from: { equipment: from, port: fromPort },
      to: { equipment: to, port: toPort },
      waypoints: [],
      rack
    })
  }
  main('line-101', adjustment, 'outlet', hydrolysis, 'inlet', 7)
  main('line-102', hydrolysis, 'outlet', anoxic, 'inlet', 7)
  main('line-103', anoxic, 'outlet', aerobic, 'inlet', 7)
  main('line-104', aerobic, 'outlet', 'tk105', 'inlet', 7)
  main('line-105', 'tk105', 'outlet', contact, 'inlet', 6)

  pipelines.push({
    id: 'line-201',
    medium: 'sludge',
    label: 'TK105 → P203A 回流污泥',
    diameter: 0.2,
    from: { equipment: 'tk105', port: 'sludge' },
    to: { equipment: returnA, port: 'suction' },
    waypoints: [],
    rack: -1.5
  })
  pipelines.push({
    id: 'line-202',
    medium: 'sludge',
    label: 'P203A → TK103 回流',
    diameter: 0.2,
    from: { equipment: returnA, port: 'discharge' },
    to: { equipment: anoxic, port: 'sludge-return' },
    waypoints: [],
    rack: 6.5
  })
  pipelines.push({
    id: 'line-301',
    medium: 'air',
    label: 'B101A → TK104 曝气',
    diameter: 0.3,
    from: { equipment: 'b101a', port: 'outlet' },
    to: { equipment: aerobic, port: 'air-inlet' },
    waypoints: [],
    rack: 7.5
  })
  pipelines.push({
    id: 'line-401',
    medium: 'chemical',
    label: 'D101 → TK102 加药',
    diameter: 0.1,
    from: { equipment: 'd101', port: 'outlet' },
    to: { equipment: hydrolysis, port: 'chemical-inlet' },
    waypoints: [],
    rack: 5.5
  })

  return {
    build: () => ({
      dsl: DSL_NAME,
      version: DSL_VERSION,
      name: '水处理厂工艺场景',
      site: { width: 64, depth: 48, grid: true },
      levels: [{ id: 'ground', name: '地面', elevation: 0 }, { id: 'rack', name: '管廊', elevation: 7 }],
      media,
      equipment,
      pipelines
    })
  }
}
