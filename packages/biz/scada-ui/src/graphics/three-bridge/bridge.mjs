import { EQUIPMENT_TYPES, INDUSTRIAL_SCENE_SCHEMA, validateIndustrialScene } from '../../views/scada/text-to-3d/industrial/dsl.mjs'

// 名义尺寸（米）：图纸只给示意拓扑，尺寸必须由调用方显式覆盖才可信。
const sizes = { basin: [8, 3, 6], 'circular-basin': [8, 3, 8], tank: [3, 4, 3], pump: [2, 1.2, 1.2], blower: [2.4, 1.8, 1.4], mixer: [1, 3, 1], scraper: [6, 1, 6], motor: [1.6, 0.9, 0.9], valve: [1, 1, 1], filter: [8, 3, 6], 'heat-exchanger': [2, 2, 1.2], 'cooling-tower': [6, 8, 6] }

// 2D 图元 → 3D 设备族的默认语义映射。这是「图元库语义」而不是几何换算：
// 一个图元只能挑一个设备族，能用但不精确的映射（horizontal-tank → tank）单独在转换时报警。
// 宿主可以整体替换（symbolMapping），但替换值必须是 DSL 里真实存在的设备类型。
export const SYMBOL_EQUIPMENT_TYPES = Object.freeze({
  'centrifugal-pump': 'pump', 'gear-pump': 'pump', pump: 'pump',
  'vertical-tank': 'tank', 'horizontal-tank': 'tank', 'pressure-vessel': 'tank', reactor: 'tank', tank: 'tank',
  'gate-valve': 'valve', 'control-valve': 'valve', 'check-valve': 'valve', 'solenoid-valve': 'valve', valve: 'valve',
  fan: 'blower', blower: 'blower', compressor: 'blower', basin: 'basin', 'rectangular-basin': 'basin',
  'circular-basin': 'circular-basin', clarifier: 'circular-basin', mixer: 'mixer', agitator: 'mixer', scraper: 'scraper',
  motor: 'motor',
  // 图元库里已有、之前没有 3D 家族的三种水处理设备。
  filter: 'filter', 'heat-exchanger': 'heat-exchanger', 'cooling-tower': 'cooling-tower'
})

export const DEFAULT_CONVERSION_OPTIONS = Object.freeze({ layout: 'schematic', metersPerUnit: 0.01, elevation: 0, rack: 4, spacing: 3, name: 'Drawing conversion', defaultSizeByType: Object.freeze(Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, Object.freeze(value)]))), equipmentOverrides: Object.freeze({}), symbolMapping: SYMBOL_EQUIPMENT_TYPES })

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
    // 图元 → 设备族：只允许 DSL 里真实存在的族，避免宿主/模型把拼错的类型传进来后静默降级。
    symbolMapping: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.keys(SYMBOL_EQUIPMENT_TYPES).map(code => [code, { enum: EQUIPMENT_TYPES }])) },
    equipmentOverrides: { type: 'object', additionalProperties: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries({ ...equipmentSchema.properties, size: sizeSchema }).filter(([key]) => key !== 'id')) } }
  }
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
  const options = {
    ...DEFAULT_CONVERSION_OPTIONS,
    ...input,
    defaultSizeByType: { ...sizes, ...input.defaultSizeByType },
    symbolMapping: { ...SYMBOL_EQUIPMENT_TYPES, ...input.symbolMapping }
  }
  requireValue(['schematic', 'plan'].includes(options.layout), 'invalid layout')
  requireValue(finite(options.metersPerUnit, Number.MIN_VALUE, Number.MAX_VALUE), 'metersPerUnit must be positive')
  requireValue(finite(options.spacing, Number.MIN_VALUE, 1000), 'spacing must be positive and <= 1000')
  requireValue(finite(options.elevation, -100, 500) && finite(options.rack, -100, 200), 'invalid elevation/rack')
  requireValue(record(options.equipmentOverrides), 'equipmentOverrides must be an object')
  requireValue(input.defaultSizeByType === undefined || record(input.defaultSizeByType), 'defaultSizeByType must be an object')
  const mapping = input.symbolMapping ?? {}
  requireValue(record(mapping), 'symbolMapping must be an object')
  // 只校验调用方显式传入的那几条：默认表是模块自带的，写错应当在开发期就暴露，
  // 而不是让运行时静默降级成「不支持该图元」。
  for (const [code, type] of Object.entries(mapping)) {
    requireValue(EQUIPMENT_TYPES.includes(type), `invalid symbol mapping: ${code} → ${type}`)
  }
  // 显式传入的键单独记下来：它们压过图元库自己的 `equipmentType` 声明，
  // 而模块自带的默认映射只做兜底。否则界面上的映射面板改了也不生效（内置图元全被声明吃掉）。
  options.symbolMappingExplicit = new Set(Object.keys(mapping))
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
  warnings.push(`${item.id}: 绑定无法唯一映射，请用 equipmentOverrides.binding 显式指定`)
  return {}
}
// 端口语义优先取图元库自己的声明（medium / direction / mechanical）；
// 只有自定义图元没写声明时才按设备族兜底，并把「哪几台在兜底」汇总成一条说明 ——
// 逐台各报一条会把真正的缺陷（未转换的设备、未转换的连线）淹掉。
const PORT_ID_DIRECTIONS = { in: 'in', inlet: 'in', suction: 'in', out: 'out', outlet: 'out', discharge: 'out' }
function portsFor(item, definition, type, size, options, notes) {
  const override = options.equipmentOverrides[item.id]
  if (override?.ports) { return structuredClone(override.ports) }
  if (!definition?.ports?.length) { return [] }
  const declared = definition.ports.filter((port) => port.medium !== undefined || port.direction !== undefined || port.mechanical === true)
  // 全部端口都声明了机械连接（电机出轴）：不生成工艺端口，也没什么可推断的。
  if (declared.length === definition.ports.length && declared.every((port) => port.mechanical === true)) {
    notes.mechanicalOnly.push(item.id)
    return []
  }
  const fallbackMedium = type === 'blower' ? 'air' : 'process'
  const ports = []
  for (const port of definition.ports) {
    if (port.mechanical === true) {
      notes.mechanicalOnly.push(item.id)
      continue
    }
    if (port.medium === undefined) { notes.mediumAssumed.push(`${item.id}.${port.id}`) }
    if (port.direction === undefined) { notes.directionAssumed.push(`${item.id}.${port.id}`) }
    ports.push({
      id: port.id,
      medium: port.medium ?? fallbackMedium,
      direction: port.direction ?? PORT_ID_DIRECTIONS[port.id] ?? 'both',
      at: [(port.x / definition.width - 0.5) * size[0], 0, (port.y / definition.height - 0.5) * size[2]],
      diameter: 0.15
    })
  }
  return ports
}

// 拆出来的端口 id 仍要满足 DSL 的 ID_PATTERN（字母开头、<=64），且不能和已有端口撞名。
function uniquePortId(ports, base) {
  const taken = new Set(ports.map((port) => port.id))
  const stem = base.slice(0, 60)
  let candidate = stem
  let index = 2
  while (taken.has(candidate)) { candidate = `${stem}-${index}`; index += 1 }
  return candidate
}

// 电机没有工艺端口，但「缺端口」和「名字写错」是两回事，必须分别说清楚。
function portMissingReason(equipment, portId) {
  return equipment.type === 'motor'
    ? `设备 ${equipment.id} 是电机，只有机械出轴，没有工艺端口可接`
    : `设备 ${equipment.id} 没有端口 ${portId}`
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
  const notes = { mediumAssumed: [], directionAssumed: [], mechanicalOnly: [] }
  for (const item of items) {
    const override = options.equipmentOverrides[item.id] ?? {}
    const definition = definitions.get(item.symbol)
    // 优先级：设备级显式覆盖 > 调用方显式给的映射 > 图元库自身的设备族声明 > 默认映射表兜底。
    // 「显式 vs 默认」必须分开：默认表随模块发布，不能让一次 `symbolMapping` 覆盖
    // 把内置图元的声明顶掉；但用户在界面上选了别的设备族时，必须真的生效。
    const explicit = item.symbol && options.symbolMappingExplicit.has(item.symbol)
    const type =
      override.type ??
      (explicit ? options.symbolMapping[item.symbol] : undefined) ??
      definition?.equipmentType ??
      (item.symbol && options.symbolMapping[item.symbol])
    if (!type || (!definition && !override.type)) {
      warnings.push(`${item.id}: 不支持的图元 ${item.symbol ?? `shape ${item.kind}`}（该图元没有默认设备族），需用 equipmentOverrides.type 指定设备类型`)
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
    equipment.push({ id: item.id, type, label: item.label ?? item.text ?? item.id, tag: '', position, rotation: -(item.rotation ?? 0), size, params: {}, binding: override.binding ?? bindingFor(item, definition, warnings), ports: portsFor(item, definition, type, size, options, notes), ...structuredClone(override) })
    sources[item.id] = item.id
    if (item.symbol === 'horizontal-tank' || item.symbol === 'reactor' || item.symbol === 'compressor') {
      warnings.push(`${item.id}: ${item.symbol} 暂用 ${type} 设备族近似表达`)
    }
    if (item.hidden || item.visibleWhen || item.animations || item.eventBindings?.length) {
      warnings.push(`${item.id}: 可见性、动画与交互规则未迁移`)
    }
  }
  requireValue(equipment.length > 0, 'no supported equipment')
  if (notes.mediumAssumed.length) {
    warnings.push(`${notes.mediumAssumed.join('、')}: 图元没有声明端口介质，已按设备类型兜底（风机 air、其余 process）；与真实工艺不符时请在图元里声明 medium 或用 equipmentOverrides.ports 指定`)
  }
  if (notes.directionAssumed.length) {
    warnings.push(`${notes.directionAssumed.join('、')}: 图元没有声明端口方向，已按端口名推断（in/out 之外的按双向）；连线方向仍以流出处（起点）为准`)
  }
  if (notes.mechanicalOnly.length) {
    warnings.push(`${notes.mechanicalOnly.join('、')}: 电机出轴是机械连接，不生成工艺端口（需要接口请用 equipmentOverrides.ports）`)
  }
  if (options.layout === 'schematic') {
    warnings.push('示意布局按输入顺序排成网格并使用名义尺寸，不是实测厂区布置')
    const columns = Math.ceil(Math.sqrt(equipment.length))
    const pitch = Math.max(...equipment.map(item => Math.max(...item.size))) + options.spacing
    equipment.forEach((item, index) => {
      if (!options.equipmentOverrides[item.id]?.position) { item.position = [(index % columns - (columns - 1) / 2) * pitch, item.position[1], (Math.floor(index / columns) - (Math.ceil(equipment.length / columns) - 1) / 2) * pitch] }
    })
  } else {
    warnings.push('平面布局只缩放图元中心，设备尺寸仍取名义值（除非显式覆盖）')
    const free = equipment.filter(item => !options.equipmentOverrides[item.id]?.position)
    const centerX = free.length ? (Math.min(...free.map(item => item.position[0])) + Math.max(...free.map(item => item.position[0]))) / 2 : 0
    const centerZ = free.length ? (Math.min(...free.map(item => item.position[2])) + Math.max(...free.map(item => item.position[2]))) / 2 : 0
    for (const item of free) { item.position = [item.position[0] - centerX, item.position[1], item.position[2] - centerZ] }
  }
  const byId = new Map(equipment.map(item => [item.id, item]))
  // 只有 equipmentOverrides.ports 才是「用户声明的介质」；其余是 catalog 没有介质数据时的推断值。
  const explicitIds = new Set(Object.entries(options.equipmentOverrides).filter(([, value]) => value?.ports).map(([id]) => id))
  // 第一遍：判定每条连接能否转换并定出介质，不碰端口 —— 端口是逐口的，一条线不能随手改整台设备的口。
  const accepted = []
  for (const connection of scene.connections) {
    const fromNode = connection.from?.node
    const toNode = connection.to?.node
    const fromEquipment = byId.get(fromNode)
    const toEquipment = byId.get(toNode)
    const from = fromEquipment?.ports.find((port) => port.id === connection.from?.port)
    const to = toEquipment?.ports.find((port) => port.id === connection.to?.port)
    // 每条丢弃的连接只给一个原因：用户要知道该改哪一侧，而不是在五种可能性里猜。
    const reason =
      !fromEquipment ? `缺少设备 ${fromNode}`
        : !from ? portMissingReason(fromEquipment, connection.from?.port)
          : !toEquipment ? `缺少设备 ${toNode}`
            : !to ? portMissingReason(toEquipment, connection.to?.port)
              : fromNode === toNode && connection.from.port === connection.to.port ? '自环（起点与终点是同一端口）'
                : from.direction === 'in' ? `起点端口 ${from.id} 方向是 in，只能作终点；请改用 out 或 both 端口`
                  : to.direction === 'out' ? `终点端口 ${to.id} 方向是 out，只能作起点；请改用 in 或 both 端口`
                    : ''
    if (reason) {
      warnings.push(`${connection.id}: 连接未转换：${reason}`)
      continue
    }
    const fromExplicit = explicitIds.has(fromNode)
    const toExplicit = explicitIds.has(toNode)
    // 介质冲突只在两侧都显式声明时才算真冲突。catalog 没有介质数据，本模块的推断值之间不一致
    // 只说明默认值不同，不能拿它否决用户画出的拓扑 —— 否则「曝气风机 → 曝气池」这类最常见的
    // 水处理连线永远转不出管线，而用户看到的原因会指向一张他并没有写错介质的图纸。
    if (fromExplicit && toExplicit && from.medium !== to.medium) {
      warnings.push(`${connection.id}: 连接未转换：介质不一致：${fromNode}.${from.id} 是 ${from.medium}，${toNode}.${to.id} 是 ${to.medium}`)
      continue
    }
    // 显式声明优先；两侧都是推断时以流出处（起点）为准。
    accepted.push({ connection, fromNode, toNode, from, to, medium: fromExplicit || !toExplicit ? from.medium : to.medium })
  }
  // 第二遍：收敛端口介质。DSL 的每个端口只有一个 medium，一个口接了两路不同介质时只能拆口，
  // 不能挑一个丢掉另一条线 —— 那是静默丢用户拓扑。
  const portKey = (equipmentId, portId) => `${equipmentId}\u0000${portId}`
  const mediaByPort = new Map()
  for (const item of accepted) {
    for (const [equipmentId, port] of [[item.fromNode, item.from], [item.toNode, item.to]]) {
      const key = portKey(equipmentId, port.id)
      const media = mediaByPort.get(key) ?? []
      if (!media.includes(item.medium)) { media.push(item.medium) }
      mediaByPort.set(key, media)
    }
  }
  const portIdFor = new Map()
  const splitNotes = []
  for (const item of equipment) {
    const explicit = explicitIds.has(item.id)
    for (const port of [...item.ports]) {
      const media = mediaByPort.get(portKey(item.id, port.id)) ?? []
      if (!media.length) { continue }
      if (explicit) {
        portIdFor.set(`${portKey(item.id, port.id)}\u0000${port.medium}`, port.id)
        continue
      }
      portIdFor.set(`${portKey(item.id, port.id)}\u0000${media[0]}`, port.id)
      port.medium = media[0]
      if (media.length > 1) {
        const created = [port.id]
        for (const medium of media.slice(1)) {
          const id = uniquePortId(item.ports, `${port.id}-${medium.replace(/[^A-Za-z0-9_-]/g, '-')}`)
          item.ports.push({ ...port, id, medium, at: [...port.at] })
          portIdFor.set(`${portKey(item.id, port.id)}\u0000${medium}`, id)
          created.push(`${id}(${medium})`)
        }
        splitNotes.push(`${item.id}.${port.id}: 同时接了 ${media.join(' 与 ')}，图元库只有这一个接口，已按介质拆分为 ${created.join('、')}`)
      }
    }
  }
  const pipelines = []
  for (const item of accepted) {
    const from = portIdFor.get(`${portKey(item.fromNode, item.from.id)}\u0000${item.medium}`)
    const to = portIdFor.get(`${portKey(item.toNode, item.to.id)}\u0000${item.medium}`)
    // 理论上不会缺；缺了就是上面的拆口逻辑漏了一种组合，明确报错而不是写进一份坏文档。
    requireValue(from !== undefined && to !== undefined, `unresolved port for connection: ${item.connection.id}`)
    pipelines.push({ id: item.connection.id, medium: item.medium, label: '', diameter: Math.min(item.from.diameter, item.to.diameter), from: { equipment: item.fromNode, port: from }, to: { equipment: item.toNode, port: to }, waypoints: [], rack: options.rack })
    sources[item.connection.id] = item.connection.id
  }
  warnings.push(...splitNotes)
  const mediaIds = new Set(['process', ...equipment.flatMap(item => item.ports.map(port => port.medium))])
  const document = validateIndustrialScene({ dsl: 'industrial-scene', version: 1, name: options.name, site: { width: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[0]) + Math.max(...item.size) + 4)), depth: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[2]) + Math.max(...item.size) + 4)), grid: true }, levels: [{ id: 'ground', name: 'Ground', elevation: options.elevation }, { id: 'rack', name: 'Pipe rack', elevation: options.rack }], media: [...mediaIds].map(id => ({ id, name: id, color: id === 'air' ? '#c9a227' : '#2f7fb5' })), equipment, pipelines })
  return { document, warnings, sources }
}
