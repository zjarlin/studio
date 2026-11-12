import { EQUIPMENT_TYPES, INDUSTRIAL_SCENE_SCHEMA, validateIndustrialScene } from '../../views/scada/text-to-3d/industrial/dsl.mjs'

const sizes = { basin: [8, 3, 6], 'circular-basin': [8, 3, 8], tank: [3, 4, 3], pump: [2, 1.2, 1.2], blower: [2.4, 1.8, 1.4], mixer: [1, 3, 1], scraper: [6, 1, 6], valve: [1, 1, 1] }
export const DEFAULT_CONVERSION_OPTIONS = Object.freeze({ layout: 'schematic', metersPerUnit: 0.01, elevation: 0, rack: 4, spacing: 3, name: 'Drawing conversion', defaultSizeByType: Object.freeze(Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, Object.freeze(value)]))), equipmentOverrides: Object.freeze({}) })
const equipmentSchema = INDUSTRIAL_SCENE_SCHEMA.properties.equipment.items
const sizeSchema = { type: 'array', items: { type: 'number', minimum: 0.05, maximum: 200 }, minItems: 3, maxItems: 3 }
export const CONVERSION_OPTIONS_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    layout: { enum: ['schematic', 'plan'], default: 'schematic' },
    metersPerUnit: { type: 'number', exclusiveMinimum: 0, default: 0.01 },
    elevation: { type: 'number', minimum: -100, maximum: 500, default: 0 },
    rack: { type: 'number', minimum: -100, maximum: 200, default: 4 },
    spacing: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 3 },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    defaultSizeByType: { type: 'object', additionalProperties: false, properties: Object.fromEntries(EQUIPMENT_TYPES.map(type => [type, sizeSchema])) },
    equipmentOverrides: { type: 'object', additionalProperties: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries({ ...equipmentSchema.properties, size: sizeSchema }).filter(([key]) => key !== 'id')) } }
  }
}
const symbolTypes = {
  'centrifugal-pump': 'pump', 'gear-pump': 'pump', pump: 'pump',
  'vertical-tank': 'tank', 'horizontal-tank': 'tank', 'pressure-vessel': 'tank', reactor: 'tank', tank: 'tank',
  'gate-valve': 'valve', 'control-valve': 'valve', 'check-valve': 'valve', 'solenoid-valve': 'valve', valve: 'valve',
  fan: 'blower', blower: 'blower', compressor: 'blower', basin: 'basin', 'rectangular-basin': 'basin',
  'circular-basin': 'circular-basin', clarifier: 'circular-basin', mixer: 'mixer', agitator: 'mixer', scraper: 'scraper'
}
const idPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const bindingPattern = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
function requireValue(condition, message) {
  if (!condition) { throw new Error(`drawing-conversion: ${message}`) }
}
function finite(value, min, max) { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max }
function validateOptions(input) {
  requireValue(record(input), 'options must be an object')
  requireValue(Object.keys(input).every(key => key in CONVERSION_OPTIONS_SCHEMA.properties), 'unknown option')
  const options = { ...DEFAULT_CONVERSION_OPTIONS, ...input, defaultSizeByType: { ...sizes, ...input.defaultSizeByType } }
  requireValue(['schematic', 'plan'].includes(options.layout), 'invalid layout')
  requireValue(finite(options.metersPerUnit, Number.MIN_VALUE, Number.MAX_VALUE), 'metersPerUnit must be positive')
  requireValue(finite(options.spacing, Number.MIN_VALUE, 1000), 'spacing must be positive and <= 1000')
  requireValue(finite(options.elevation, -100, 500) && finite(options.rack, -100, 200), 'invalid elevation/rack')
  requireValue(record(options.equipmentOverrides), 'equipmentOverrides must be an object')
  requireValue(input.defaultSizeByType === undefined || record(input.defaultSizeByType), 'defaultSizeByType must be an object')
  for (const [type, size] of Object.entries(options.defaultSizeByType)) {
    requireValue(EQUIPMENT_TYPES.includes(type) && Array.isArray(size) && size.length === 3 && size.every(n => finite(n, 0.05, 200)), `invalid default size: ${type}`)
  }
  return options
}
function bindingFor(item, definition, warnings) {
  if (!item.binding) { return {} }
  const targets = (definition?.signals ?? []).filter(signal => ['level', 'running', 'state'].includes(signal))
  const variable = item.binding.variableId
  if (typeof variable === 'string' && bindingPattern.test(variable) && targets.length === 1 && !item.binding.api && !item.binding.deviceId && !item.binding.key) {
    return { [targets[0]]: variable }
  }
  warnings.push(`${item.id}: binding cannot be mapped unambiguously; supply equipmentOverrides.binding`)
  return {}
}
function portsFor(item, definition, type, size, options, warnings) {
  const override = options.equipmentOverrides[item.id]
  if (override?.ports) { return structuredClone(override.ports) }
  if (!definition?.ports?.length) { return [] }
  const medium = type === 'blower' ? 'air' : 'process'
  warnings.push(`${item.id}: catalog has no process medium/direction; assumed ${medium}, in/out by port name and both otherwise`)
  return definition.ports.map(port => ({ id: port.id, medium, direction: ({ in: 'in', inlet: 'in', suction: 'in', out: 'out', outlet: 'out', discharge: 'out' })[port.id] ?? 'both', at: [(port.x / definition.width - 0.5) * size[0], 0, (port.y / definition.height - 0.5) * size[2]], diameter: 0.15 }))
}

// 图纸只读转换；任何无法表达的图元、绑定和连接都在报告中逐项说明。
export function drawingToIndustrial(scene, catalog, input = {}) {
  const options = validateOptions(input)
  requireValue(record(scene) && scene.version === 1 && Array.isArray(scene.nodes) && Array.isArray(scene.connections) && (scene.shapes === undefined || Array.isArray(scene.shapes)), 'invalid drawing scene')
  requireValue(Array.isArray(catalog), 'catalog must be an array')
  const warnings = []
  const sources = Object.create(null)
  const definitions = new Map(catalog.map(item => [item.code, item]))
  const items = [...scene.nodes, ...(scene.shapes ?? [])]
  const ids = new Set()
  for (const item of [...items, ...scene.connections]) {
    requireValue(record(item) && typeof item.id === 'string' && idPattern.test(item.id) && !ids.has(item.id), `invalid/duplicate id: ${item?.id}`)
    ids.add(item.id)
  }
  for (const [id, override] of Object.entries(options.equipmentOverrides)) {
    requireValue(items.some(item => item.id === id), `override references missing item: ${id}`)
    requireValue(record(override) && Object.keys(override).every(key => key !== 'id' && key in equipmentSchema.properties), `invalid override: ${id}`)
  }
  const equipment = []
  for (const item of items) {
    const override = options.equipmentOverrides[item.id] ?? {}
    const definition = definitions.get(item.symbol)
    const type = override.type ?? (item.symbol && symbolTypes[item.symbol])
    if (!type || (!definition && !override.type)) {
      warnings.push(`${item.id}: unsupported ${item.symbol ?? `shape ${item.kind}`}; explicit equipmentOverrides.type required`)
      continue
    }
    requireValue(EQUIPMENT_TYPES.includes(type), `invalid equipment type: ${item.id}`)
    requireValue(finite(item.x, -1e9, 1e9) && finite(item.y, -1e9, 1e9), `invalid coordinates: ${item.id}`)
    const size = override.size ?? options.defaultSizeByType[type]
    requireValue(Array.isArray(size) && size.length === 3 && size.every(n => finite(n, 0.05, 200)), `invalid size: ${item.id}`)
    const scale = item.scale ?? 1
    requireValue(finite(scale, Number.MIN_VALUE, 1e6), `invalid scale: ${item.id}`)
    const width = definition?.width ?? item.width ?? 0
    const height = definition?.height ?? item.height ?? 0
    const center = [(item.x + width * scale / 2) * options.metersPerUnit, (item.y + height * scale / 2) * options.metersPerUnit]
    const position = override.position ?? [center[0], options.elevation + size[1] / 2, center[1]]
    equipment.push({ id: item.id, type, label: item.label ?? item.text ?? item.id, tag: '', position, rotation: -(item.rotation ?? 0), size, params: {}, binding: override.binding ?? bindingFor(item, definition, warnings), ports: portsFor(item, definition, type, size, options, warnings), ...structuredClone(override) })
    sources[item.id] = item.id
    if (item.symbol === 'horizontal-tank' || item.symbol === 'reactor' || item.symbol === 'compressor') {
      warnings.push(`${item.id}: ${item.symbol} approximated by ${type} equipment family`)
    }
    if (item.hidden || item.visibleWhen || item.animations || item.eventBindings?.length) {
      warnings.push(`${item.id}: visibility, animation and interaction rules are not transferred`)
    }
  }
  requireValue(equipment.length > 0, 'no supported equipment')
  if (options.layout === 'schematic') {
    warnings.push('schematic layout uses ordered grid positions and nominal equipment dimensions; not a surveyed plant layout')
    const columns = Math.ceil(Math.sqrt(equipment.length))
    const pitch = Math.max(...equipment.map(item => Math.max(...item.size))) + options.spacing
    equipment.forEach((item, index) => {
      if (!options.equipmentOverrides[item.id]?.position) { item.position = [(index % columns - (columns - 1) / 2) * pitch, item.position[1], (Math.floor(index / columns) - (Math.ceil(equipment.length / columns) - 1) / 2) * pitch] }
    })
  } else {
    warnings.push('plan layout scales drawing centers only; equipment dimensions remain nominal unless explicitly overridden')
    const free = equipment.filter(item => !options.equipmentOverrides[item.id]?.position)
    const centerX = free.length ? (Math.min(...free.map(item => item.position[0])) + Math.max(...free.map(item => item.position[0]))) / 2 : 0
    const centerZ = free.length ? (Math.min(...free.map(item => item.position[2])) + Math.max(...free.map(item => item.position[2]))) / 2 : 0
    for (const item of free) { item.position = [item.position[0] - centerX, item.position[1], item.position[2] - centerZ] }
  }
  const byId = new Map(equipment.map(item => [item.id, item]))
  const pipelines = []
  for (const connection of scene.connections) {
    const from = byId.get(connection.from?.node)?.ports.find(port => port.id === connection.from.port)
    const to = byId.get(connection.to?.node)?.ports.find(port => port.id === connection.to.port)
    const valid = from && to && from.direction !== 'in' && to.direction !== 'out' && from.medium === to.medium && !(connection.from.node === connection.to.node && connection.from.port === connection.to.port)
    if (!valid) {
      warnings.push(`${connection.id}: connection not converted (missing equipment/port, incompatible direction or medium, or self-loop)`)
      continue
    }
    pipelines.push({ id: connection.id, medium: from.medium, label: '', diameter: Math.min(from.diameter, to.diameter), from: { equipment: connection.from.node, port: from.id }, to: { equipment: connection.to.node, port: to.id }, waypoints: [], rack: options.rack })
    sources[connection.id] = connection.id
  }
  const mediaIds = new Set(['process', ...equipment.flatMap(item => item.ports.map(port => port.medium))])
  const document = validateIndustrialScene({ dsl: 'industrial-scene', version: 1, name: options.name, site: { width: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[0]) + Math.max(...item.size) + 4)), depth: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[2]) + Math.max(...item.size) + 4)), grid: true }, levels: [{ id: 'ground', name: 'Ground', elevation: options.elevation }, { id: 'rack', name: 'Pipe rack', elevation: options.rack }], media: [...mediaIds].map(id => ({ id, name: id, color: id === 'air' ? '#c9a227' : '#2f7fb5' })), equipment, pipelines })
  return { document, warnings, sources }
}
