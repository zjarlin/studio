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
  'motor', // 电动机 / 驱动
  'valve', // 阀门
  'filter', // 滤池 / 滤罐（滤料层 + 集水区）
  'heat-exchanger', // 管壳式换热器（壳体侧 + 管程侧）
  'cooling-tower' // 机械通风冷却塔（集水池 + 填料 + 风机）
]

// 界面方向约定：设备中心为 position，端口 at 是设备局部坐标，随 rotation 绕 Y 轴旋转。
export const PORT_DIRECTIONS = ['in', 'out', 'both']

const TYPE_SET = new Set(EQUIPMENT_TYPES)
const DIRECTION_SET = new Set(PORT_DIRECTIONS)
const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const BINDING_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const EQUIPMENT_KEYS = ['id', 'type', 'label', 'tag', 'position', 'rotation', 'size', 'color', 'params', 'ports', 'binding']
const PLACED_EQUIPMENT_KEYS = [...EQUIPMENT_KEYS, 'symbol']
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
  motor: '#8d99ae',
  valve: '#e2e8f0',
  filter: '#8fa3b8',
  'heat-exchanger': '#b0b6c0',
  'cooling-tower': '#9bb0a8'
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
  motor: {},
  valve: {},
  filter: { fill: [0, 1], wall: [0.05, 1] },
  'heat-exchanger': {},
  'cooling-tower': { fill: [0, 1] }
}
// 字符串参数：不需要上下限，按设备类型声明；只有实际读取 waterColor 的池体与储罐允许填写。
const PARAM_STRINGS = {
  basin: ['waterColor'],
  'circular-basin': ['waterColor'],
  tank: ['waterColor'],
  pump: [],
  blower: [],
  mixer: [],
  scraper: [],
  motor: [],
  valve: [],
  filter: ['waterColor'],
  'heat-exchanger': [],
  'cooling-tower': ['waterColor']
}
// 布尔参数不需要上下限，单独列出。
const PARAM_FLAGS = {
  basin: [],
  'circular-basin': ['bridge', 'scraper'],
  tank: [],
  pump: [],
  blower: [],
  mixer: [],
  scraper: [],
  motor: [],
  valve: ['wheel'],
  filter: [],
  'heat-exchanger': [],
  'cooling-tower': []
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
// strict 结构化输出无法省略对象键，可选字段用 null 表示「未设置」，校验与归一化时一律剔除。
const absent = (value) => value === undefined || value === null

// 校验设备参数：数值参数检查范围，布尔参数检查类型，未知字段拒绝。
function validateParams(type, params, detail) {
  const value = params ?? {}
  requireValue(record(value), 'params', detail)
  const numeric = PARAM_RULES[type]
  const flags = PARAM_FLAGS[type]
  const strings = PARAM_STRINGS[type]
  // strict Schema 会带上全部参数键并用 null 表示「不适用」，先剔除再按设备类型做白名单。
  const present = Object.fromEntries(Object.entries(value).filter(([, item]) => !absent(item)))
  const allowed = [...Object.keys(numeric), ...flags, ...strings]
  const unsupported = Object.keys(present).filter((key) => !allowed.includes(key))
  // 报错带上具体键名：模型最容易犯的错是给矩形池写 bridge/scraper 或给泵写 fill。
  requireValue(unsupported.length === 0, 'params', unsupported.length > 0 ? `${detail}.${unsupported.join(',')}` : detail)
  const result = {}
  for (const [key, [low, high]] of Object.entries(numeric)) {
    if (absent(present[key])) {
      continue
    }
    requireValue(finite(present[key], low, high), 'params', `${detail}.${key}`)
    result[key] = present[key]
  }
  for (const key of flags) {
    if (absent(present[key])) {
      continue
    }
    requireValue(typeof present[key] === 'boolean', 'params', `${detail}.${key}`)
    result[key] = present[key]
  }
  for (const key of strings) {
    if (absent(present[key])) {
      continue
    }
    requireValue(typeof present[key] === 'string' && COLOR_PATTERN.test(present[key]), 'params', `${detail}.${key}`)
    result[key] = present[key]
  }
  if (result.partitions !== undefined) {
    requireValue(Number.isInteger(result.partitions), 'params', `${detail}.partitions`)
  }
  if (result.blades !== undefined) {
    requireValue(Number.isInteger(result.blades), 'params', `${detail}.blades`)
  }
  return result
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
  requireValue(absent(value.grid) || typeof value.grid === 'boolean', 'site', 'grid')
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

function validateVisual(visual) {
  requireValue(record(visual), 'equipment', 'symbol.visual')
  if (visual.kind === 'preset') {
    requireValue(sameKeys(visual, ['kind']), 'equipment', 'symbol.preset')
    return { kind: visual.kind }
  }
  if (visual.kind === 'glb') {
    requireValue(sameKeys(visual, ['kind', 'modelId']) && text(visual.modelId, 180) &&
      /^glb\/[\w-]+\/[\w-]+\.glb$/.test(visual.modelId), 'equipment', 'symbol.modelId')
    return { kind: visual.kind, modelId: visual.modelId }
  }
  requireValue(visual.kind === 'sfc' && sameKeys(visual, ['kind', 'size', 'running', 'shapes']) &&
    vec(visual.size, 0.05, 200) && typeof visual.running === 'boolean' &&
    Array.isArray(visual.shapes) && visual.shapes.length > 0 && visual.shapes.length <= 64, 'equipment', 'symbol.sfc')
  const shapes = visual.shapes.map((shape, index) => {
    const detail = `symbol.shapes[${index}]`
    requireValue(record(shape) && sameKeys(shape, ['type', 'position', 'rotation', 'size', 'color', 'spin']) &&
      ['Box', 'Sphere', 'Cylinder', 'Motor'].includes(shape.type), 'equipment', detail)
    requireValue(vec(shape.position, -200, 200) && vec(shape.size, 0.001, 200) && vec(shape.rotation, -360, 360), 'equipment', detail)
    requireValue(shape.color === 'color' || (typeof shape.color === 'string' && COLOR_PATTERN.test(shape.color)), 'equipment', `${detail}.color`)
    requireValue(typeof shape.spin === 'boolean' && (!shape.spin || shape.type === 'Motor'), 'equipment', `${detail}.spin`)
    return { type: shape.type, position: [...shape.position], rotation: [...shape.rotation], size: [...shape.size], color: shape.color, spin: shape.spin }
  })
  return { kind: visual.kind, size: [...visual.size], running: visual.running, shapes }
}

export function validateIndustrialSymbol(value) {
  requireValue(record(value) && sameKeys(value, ['type', 'size', 'color', 'visual', 'source', 'ports']) &&
    TYPE_SET.has(value.type) && vec(value.size, 0.05, 200) && typeof value.color === 'string' && COLOR_PATTERN.test(value.color), 'equipment', 'symbol')
  const visual = validateVisual(value.visual)
  const symbol = { type: value.type, size: [...value.size], color: value.color, visual }
  if (visual.kind !== 'sfc') {
    requireValue(value.source === undefined && value.ports === undefined, 'equipment', 'symbol.source')
    return symbol
  }
  requireValue(typeof value.source === 'string' && value.source.trim() && value.source.length <= 32768 &&
    visual.size.every((length, axis) => length === value.size[axis]), 'equipment', 'symbol.source')
  requireValue(Array.isArray(value.ports) && value.ports.length <= MAX_PORTS_PER_EQUIPMENT, 'port', 'symbol')
  const ids = new Set()
  const ports = value.ports.map((port) => {
    requireValue(record(port) && !ids.has(port.id) && !('medium' in port), 'port', 'symbol')
    ids.add(port.id)
    const { id, direction, at, diameter } = validatePort({ ...port, medium: 'default' }, new Set(['default']), 'symbol')
    return { id, direction, at, diameter }
  })
  return { ...symbol, source: value.source, ports }
}

function validateSnapshot(value) {
  requireValue(record(value) && sameKeys(value, ['code', 'revision', 'visual']) &&
    text(value.code, 80) && /^custom_[A-Za-z0-9_-]+$/.test(value.code) &&
    text(value.revision, 24) && /^\d+$/.test(value.revision), 'equipment', 'symbol.revision')
  return { code: value.code, revision: value.revision, visual: validateVisual(value.visual) }
}

function validateEquipment(item, mediumIds, seen) {
  requireValue(record(item) && sameKeys(item, PLACED_EQUIPMENT_KEYS), 'equipment')
  const detail = String(item?.id ?? '')
  requireValue(typeof item.id === 'string' && ID_PATTERN.test(item.id) && !seen.has(item.id), 'equipment', detail)
  requireValue(TYPE_SET.has(item.type), 'equipment', `${detail}.type`)
  requireValue(text(item.label ?? '', 100) && text(item.tag ?? '', 120), 'equipment', detail)
  requireValue(vec(item.position, -1000, 1000) && finite(item.rotation, -360, 360), 'equipment', detail)
  requireValue(vec(item.size, 0.05, 200), 'equipment', detail)
  const color = absent(item.color) ? DEFAULT_COLORS[item.type] : item.color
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
  const normalizedBinding = {}
  for (const [key, value] of Object.entries(binding)) {
    if (absent(value)) {
      continue
    }
    requireValue(typeof value === 'string' && BINDING_PATTERN.test(value), 'equipment', `${detail}.binding.${key}`)
    normalizedBinding[key] = value
  }
  seen.add(item.id)
  return {
    id: item.id,
    type: item.type,
    label: item.label ?? '',
    tag: item.tag ?? '',
    position: [...item.position],
    rotation: item.rotation,
    size: [...item.size],
    color,
    params,
    ports,
    binding: normalizedBinding,
    ...(item.symbol === undefined ? {} : { symbol: validateSnapshot(item.symbol) })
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
  // 先判自环再判方向：模型把「末端出水」写成同端口自环时，方向检查会先报 to.direction，
  // 看着像端口选错，实际缺的是下游设备 —— 自环的 detail 更接近真实原因。
  requireValue(!(from.equipment === to.equipment && from.port === to.port), 'pipeline', `${detail}.loop`)
  // 端口方向与介质必须匹配，避免出现工艺上讲不通的连接。
  requireValue(from.portDefinition.direction === 'out' || from.portDefinition.direction === 'both', 'pipeline', `${detail}.from.direction`)
  requireValue(to.portDefinition.direction === 'in' || to.portDefinition.direction === 'both', 'pipeline', `${detail}.to.direction`)
  requireValue(from.portDefinition.medium === item.medium, 'pipeline', `${detail}.medium`)
  requireValue(to.portDefinition.medium === item.medium, 'pipeline', `${detail}.medium`)
  const waypoints = item.waypoints ?? []
  requireValue(Array.isArray(waypoints) && waypoints.length <= MAX_POINTS_PER_ROUTE, 'pipeline', `${detail}.waypoints`)
  for (const point of waypoints) {
    requireValue(vec(point, -2000, 2000), 'pipeline', `${detail}.waypoints`)
  }
  requireValue(absent(item.rack) || finite(item.rack, -100, 200), 'pipeline', `${detail}.rack`)
  seen.add(item.id)
  return {
    id: item.id,
    medium: item.medium,
    label: item.label ?? '',
    diameter: item.diameter,
    from: { equipment: from.equipment, port: from.port },
    to: { equipment: to.equipment, port: to.port },
    waypoints: waypoints.map((point) => [...point]),
    rack: absent(item.rack) ? undefined : item.rack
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

export const GENERATION_INSTRUCTIONS = `你是工业流程厂区三维组态建模助手。根据用户描述生成完整的工艺场景 DSL JSON，只输出符合 Schema 的数据；不要输出 Markdown 代码块、注释或解释文字，也不要输出代码、URL、外部资源、渲染参数或 shell 指令。

坐标单位为米，Y 轴向上。site 是厂区地面尺寸（宽 X、深 Z）。equipment.position 是设备中心的世界坐标，rotation 是绕 Y 轴的度数，size 是宽、高、深，均为正数。

布局必须先算数再写坐标，输出前把每台设备的数字逐条对上：
  |position.x| + max(size) / 2 <= site.width / 2 - 2
  |position.z| + max(size) / 2 <= site.depth / 2 - 2
max(size) / 2 是设备的半边长（圆池用直径的一半），按最大边算，与 rotation 无关，不要因为旋转就少留边。
上式的含义是：设备外沿到厂区边界至少留 2 米，相邻设备之间也至少留 2 米通道。
先按用户描述的规模定 site 尺寸，再排布设备；如果按余量摆不开，就把 site 放大（例如 50 × 36 摆不下 5 个大池就用 60 × 40），不要压缩余量。
示例：site 为 50 × 36，一台 14 × 5 × 14 的二沉池 max(size) / 2 = 7，则 |position.x| <= 25 - 2 - 7 = 16、|position.z| <= 18 - 2 - 7 = 9；
写成 position = [14, 2.5, 12] 会越界 1 米被拒绝，应改写 z 为 9 或更小（如 [14, 2.5, 8]）。
再举一例：site 为 40 × 30，一台 12 × 5 × 10 的池体 max(size) / 2 = 6，则 |position.x| <= 14、|position.z| <= 9；写成 20 会越界被拒绝。
设备之间不得重叠；池体沿工艺流向排列，泵组和风机放在池体一侧的运行通道旁，管线走池顶或管廊上方，不穿过池体内部。

端口 at 是设备局部坐标，应落在设备轮廓上：|at.x| <= size[0] / 2、|at.y| <= size[1] / 2、|at.z| <= size[2] / 2。
池体进出水口一般在池壁顶端，泵口在泵体进出一侧，罐口在罐体顶部与下部封头。端口必须声明介质 medium、方向 direction（in/out/both）和管径 diameter。

pipelines 用 from/to 的 {equipment, port} 连接端口：from 必须是 direction 为 out 或 both 的端口，to 必须是 in 或 both，且两端介质与 pipelines[].medium 完全相同。
每条管线必须真正连接两台设备的两个不同端口：from 与 to 不允许指向同一台设备的同一个端口（自环会被拒绝）。
管线要成链：上一台的出水口接下一台的进水口；末端设备（如二沉池出水、接触池出水）没有下游设备时就不要生成那条管线，宁可少一条也不要写自环或悬空连接。
同一台设备可能有多个介质端口，接错介质（例如把 air 管线接到 sewage 口）同样会被拒绝。
waypoints 只写必要的折点（绝对坐标）；留空数组时系统按 rack 高度自动生成「竖管抬升 → 横管 → 竖管下落」。
rack 是管廊标高（绝对 Y）；不确定时填 null，不要填 0。

设备类型与可用参数：basin 矩形池（fill/wall/partitions/waterColor）、circular-basin 圆池（fill/wall/bridge/scraper/waterColor）、tank 立式罐（fill/wall/waterColor）、filter 滤池（fill/wall/waterColor）、cooling-tower 冷却塔（fill/waterColor）、pump 泵（无参数）、blower 鼓风机（无参数）、heat-exchanger 换热器（无参数）、mixer 搅拌器（blades）、scraper 刮泥机（无参数）、motor 电动机（无参数）、valve 阀门（wheel）。
每种设备的参数只能取该类型列出的键，其它键一律填 null：数值参数不要写成字符串，布尔参数不要写成 0/1。
参数取值范围：fill 在 0 到 1 之间（液位占比）；wall 池体 0.05 到 1、储罐 0.02 到 0.5（壁厚，米）；partitions 为 0 到 4 的整数；blades 为 2 到 6 的整数。
参数与类型必须同时选对：bridge/scraper 只属于 circular-basin —— 写 bridge/scraper 就必须把 type 写成 circular-basin，矩形池 basin 上出现这两个键会被拒绝；
partitions 只属于 basin；blades 只属于 mixer；wheel 只属于 valve；waterColor 只属于 basin/circular-basin/tank/filter/cooling-tower；pump/blower/heat-exchanger/scraper/motor 的 params 全部为 null。

strict 输出约定：Schema 里每个对象的每个字段都必须出现，不能省略键。
1. params 的 8 个键 fill/wall/partitions/bridge/scraper/blades/wheel/waterColor 每次都要给全；该类型用不到的键填 null。
2. binding 的 level/running/state 三个键都要给，未绑定填 null。
3. rack、site.grid 不确定时填 null；空集合用 []（levels、ports、pipelines、waypoints），不要写 null。
4. 所有 id（equipment、media、pipeline、端口）只能用小写英文字母、数字、下划线和连字符，并以字母开头；中文名称写进 label 或 name。
5. 介质 id 用英文标识（如 influent/sewage/sludge/air/chemical），media 至少一条，颜色用六位十六进制；端口的 medium 必须是 media 里已有的 id。

tag 只保存用户明确给出的位号，否则留空字符串。binding 只保存用户明确给出的变量标识，未给出的填 null，不得虚构实时数据或采样值。
保持所有尺寸和坐标有限、比例合理。若提供 currentScene，在其基础上执行用户修改并返回完整结果，保留无关设备与管线。`

// 结构化输出 Schema：字段与 validateIndustrialScene 一一对应。
//
// 约束：这份 Schema 直接作为 OpenAI Responses 的 `text.format.schema`（strict=true）下发，
// 因此只能使用 strict 子集 —— 每个 object 都必须写 `additionalProperties: false` 并把
// 全部 properties 列进 `required`；不允许裸 `{ "type": "object" }`，也不允许 `allOf`。
// 可选字段一律用 `["<type>", "null"]` 表达「未设置」，由 validateIndustrialScene 剔除。
// pattern / minimum / maximum / minItems / maxItems 属于 strict 允许的关键字，保留用于限制模型输出。
const idSchema = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }
const pointSchema = { type: 'array', items: { type: 'number', minimum: -2000, maximum: 2000 }, minItems: 3, maxItems: 3 }
const sizeSchema = { type: 'array', items: { type: 'number', minimum: 0.01, maximum: 200 }, minItems: 3, maxItems: 3 }
const optionalIdSchema = { type: ['string', 'null'], pattern: '^[A-Za-z][A-Za-z0-9_.:-]{0,127}$' }
// strict 模式要求对象闭合（additionalProperties: false）且 properties 全在 required 中，
// 而「哪些参数合法」取决于同级的 equipment.type，Schema 无法表达这种联动。
// 因此这里列出全部参数键、统一可空：用不到的键由模型填 null，validateParams 再按设备类型
// 白名单剔除并检查范围。这样「合法参数集」仍是 validateIndustrialScene 单点裁决。
const paramsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['fill', 'wall', 'partitions', 'bridge', 'scraper', 'blades', 'wheel', 'waterColor'],
  properties: {
    fill: { type: ['number', 'null'], minimum: 0, maximum: 1 },
    wall: { type: ['number', 'null'], minimum: 0.02, maximum: 1 },
    partitions: { type: ['integer', 'null'], minimum: 0, maximum: 4 },
    bridge: { type: ['boolean', 'null'] },
    scraper: { type: ['boolean', 'null'] },
    blades: { type: ['integer', 'null'], minimum: 2, maximum: 6 },
    wheel: { type: ['boolean', 'null'] },
    waterColor: { type: ['string', 'null'], pattern: '^#[0-9a-fA-F]{6}$' }
  }
}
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
  required: [...EQUIPMENT_KEYS],
  properties: {
    id: idSchema,
    type: { type: 'string', enum: EQUIPMENT_TYPES },
    label: { type: 'string', maxLength: 100 },
    tag: { type: 'string', maxLength: 120 },
    position: pointSchema,
    rotation: { type: 'number', minimum: -360, maximum: 360 },
    size: sizeSchema,
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    params: paramsSchema,
    ports: { type: 'array', maxItems: MAX_PORTS_PER_EQUIPMENT, items: portSchema },
    binding: {
      type: 'object',
      additionalProperties: false,
      required: BINDING_KEYS,
      properties: { level: optionalIdSchema, running: optionalIdSchema, state: optionalIdSchema }
    }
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
  required: [...PIPELINE_KEYS],
  properties: {
    id: idSchema,
    medium: idSchema,
    label: { type: 'string', maxLength: 100 },
    diameter: { type: 'number', minimum: 0.01, maximum: 5 },
    from: endpointSchema,
    to: endpointSchema,
    waypoints: { type: 'array', maxItems: MAX_POINTS_PER_ROUTE, items: pointSchema },
    rack: { type: ['number', 'null'], minimum: -100, maximum: 200 }
  }
}

export const INDUSTRIAL_SCENE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...DOCUMENT_KEYS],
  properties: {
    dsl: { type: 'string', enum: [DSL_NAME] },
    version: { type: 'integer', enum: [DSL_VERSION] },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    site: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'depth', 'grid'],
      properties: {
        width: { type: 'number', minimum: 1, maximum: 1000 },
        depth: { type: 'number', minimum: 1, maximum: 1000 },
        grid: { type: ['boolean', 'null'] }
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
