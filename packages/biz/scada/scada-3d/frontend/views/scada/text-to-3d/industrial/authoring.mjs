// 工业三维场景的手工搭建规则：图元目录、默认端口、落位与连线。
// 这里只产出 DSL 数据，不依赖 Three.js、DOM 或 Vue，编译器与工作台共用同一份默认值。
import {
  EQUIPMENT_TYPES,
  IndustrialSceneError,
  validateIndustrialSymbol,
  validateIndustrialScene
} from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

const STEP = 2
const GAP = 1

// 设备族 → 图元库默认值。新增 EQUIPMENT_TYPES 时必须同步补一条，tests/authoring.test.mjs 会拦住漏项。
export const EQUIPMENT_PALETTE = [
  {
    type: 'basin',
    labelKey: 'industrialTypeBasin',
    tagPrefix: 'TK',
    medium: 'water',
    size: [9, 5, 8],
    color: '#9aa7b4',
    params: { fill: 0.75, wall: 0.35, partitions: 0 }
  },
  {
    type: 'circular-basin',
    labelKey: 'industrialTypeCircularBasin',
    tagPrefix: 'CST',
    medium: 'water',
    size: [8, 3, 8],
    color: '#9aa7b4',
    params: { fill: 0.85, wall: 0.4, bridge: true, scraper: true }
  },
  {
    type: 'tank',
    labelKey: 'industrialTypeTank',
    tagPrefix: 'D',
    medium: 'chemical',
    size: [3, 4, 3],
    color: '#c9b458',
    params: { fill: 0.75 }
  },
  {
    type: 'pump',
    labelKey: 'industrialTypePump',
    tagPrefix: 'P',
    medium: 'water',
    size: [2.2, 1.2, 1.2],
    color: '#e2e8f0',
    params: {}
  },
  {
    type: 'blower',
    labelKey: 'industrialTypeBlower',
    tagPrefix: 'B',
    medium: 'air',
    size: [2.4, 1.8, 1.4],
    color: '#7f8c9b',
    params: {}
  },
  {
    type: 'mixer',
    labelKey: 'industrialTypeMixer',
    tagPrefix: 'M',
    medium: 'water',
    size: [0.9, 3, 0.9],
    color: '#7f8c9b',
    params: { blades: 3 }
  },
  {
    type: 'scraper',
    labelKey: 'industrialTypeScraper',
    tagPrefix: 'S',
    medium: 'water',
    size: [6, 1, 6],
    color: '#6fb3c8',
    params: {}
  },
  {
    type: 'motor',
    labelKey: 'industrialTypeMotor',
    tagPrefix: 'MTR',
    medium: 'water',
    size: [1.6, 0.9, 0.9],
    color: '#8d99ae',
    params: {}
  },
  {
    type: 'valve',
    labelKey: 'industrialTypeValve',
    tagPrefix: 'V',
    medium: 'water',
    size: [1, 1, 1],
    color: '#e2e8f0',
    params: { wheel: true }
  },
  {
    type: 'filter',
    labelKey: 'industrialTypeFilter',
    tagPrefix: 'F',
    medium: 'water',
    size: [9, 3.4, 6],
    color: '#8fa3b8',
    params: { fill: 0.75, wall: 0.3 }
  },
  {
    type: 'heat-exchanger',
    labelKey: 'industrialTypeHeatExchanger',
    tagPrefix: 'E',
    medium: 'water',
    size: [2.4, 2, 1.2],
    color: '#b0b6c0',
    params: {}
  },
  {
    type: 'cooling-tower',
    labelKey: 'industrialTypeCoolingTower',
    tagPrefix: 'CT',
    medium: 'water',
    size: [6, 8, 6],
    color: '#9bb0a8',
    params: { fill: 0.5 }
  }
]

const PALETTE_BY_TYPE = new Map(EQUIPMENT_PALETTE.map((item) => [item.type, item]))

export function equipmentPreset(type) {
  const preset = PALETTE_BY_TYPE.get(type)
  if (!preset) {
    throw new IndustrialSceneError('equipment', `${type}.type`)
  }
  return preset
}

export function nextEntityId(scene, base) {
  const used = new Set([
    ...scene.equipment.map((item) => item.id),
    ...scene.pipelines.map((item) => item.id)
  ])
  let index = 1
  while (used.has(`${base}${index}`)) {
    index += 1
  }
  return `${base}${index}`
}

export function addEquipment(scene, type, options = {}) {
  const preset = equipmentPreset(type)
  const custom = options.symbol && validateIndustrialSymbol(options.symbol.definition)
  if (custom && custom.type !== type) { throw new IndustrialSceneError('equipment', 'symbol.type') }
  const size = custom?.size ?? preset.size
  const count = scene.equipment.filter((item) => item.type === type).length + 1
  const medium = chooseMedium(scene, preset.medium)
  const position = findPlacement(scene, size)
  const equipment = {
    id: options.id ?? nextEntityId(scene, preset.type),
    type: preset.type,
    label: options.label ?? `${preset.type} ${count}`,
    tag: options.tag ?? `${preset.tagPrefix}-${count}`,
    position,
    rotation: 0,
    size: [...size],
    color: custom?.color ?? preset.color,
    params: { ...preset.params },
    ports: custom?.ports?.map(port => ({ ...port, medium })) ?? defaultPorts(preset.type, size, medium),
    ...(custom ? { symbol: { code: options.symbol.code, revision: options.symbol.revision, visual: custom.visual } } : {}),
    binding: {}
  }
  const next = validateIndustrialScene(
    { ...scene, equipment: [...scene.equipment, equipment] },
    { allowEmpty: true }
  )
  return { scene: next, id: equipment.id }
}

export function duplicateEquipment(scene, id, options = {}) {
  const original = scene.equipment.find((item) => item.id === id)
  if (!original) {
    throw new IndustrialSceneError('equipment', id)
  }
  const copy = {
    ...original,
    id: nextEntityId(scene, `${original.id}-copy`),
    label: options.label ?? (original.label ? `${original.label} 副本` : `${original.id} 副本`),
    tag: options.tag ?? (original.tag ? `${original.tag}-COPY` : `${original.id}-COPY`),
    position: findPlacement(scene, original.size, original.position),
    size: [...original.size],
    params: { ...original.params },
    ports: original.ports.map((port) => ({ ...port, at: [...port.at] })),
    binding: { ...original.binding }
  }
  const next = validateIndustrialScene(
    { ...scene, equipment: [...scene.equipment, copy] },
    { allowEmpty: true }
  )
  return { scene: next, id: copy.id }
}

export function removeEquipment(scene, id) {
  const next = {
    ...scene,
    equipment: scene.equipment.filter((item) => item.id !== id),
    pipelines: scene.pipelines.filter((item) => item.from.equipment !== id && item.to.equipment !== id)
  }
  return validateIndustrialScene(next, { allowEmpty: true })
}

export function connectPorts(scene, from, to) {
  const fromEquipment = scene.equipment.find((item) => item.id === from.equipment)
  const toEquipment = scene.equipment.find((item) => item.id === to.equipment)
  if (!fromEquipment || !toEquipment) {
    throw new IndustrialSceneError('pipeline', 'equipment')
  }
  if (fromEquipment.id === toEquipment.id) {
    throw new IndustrialSceneError('pipeline', 'self')
  }
  const fromPort = fromEquipment.ports.find((item) => item.id === from.port)
  const toPort = toEquipment.ports.find((item) => item.id === to.port)
  if (!fromPort || !toPort) {
    throw new IndustrialSceneError('pipeline', 'port')
  }
  const canSource = (port) => port.direction === 'out' || port.direction === 'both'
  const canTarget = (port) => port.direction === 'in' || port.direction === 'both'
  let source = { equipment: fromEquipment, port: fromPort }
  let target = { equipment: toEquipment, port: toPort }
  if (!canSource(source.port) || !canTarget(target.port)) {
    if (canSource(target.port) && canTarget(source.port)) {
      [source, target] = [target, source]
    } else {
      throw new IndustrialSceneError('pipeline', 'direction')
    }
  }
  const pipeline = {
    id: nextEntityId(scene, 'line'),
    medium: source.port.medium,
    label: `${source.equipment.label || source.equipment.id} → ${target.equipment.label || target.equipment.id}`,
    diameter: source.port.diameter,
    from: { equipment: source.equipment.id, port: source.port.id },
    to: { equipment: target.equipment.id, port: target.port.id },
    waypoints: []
  }
  const next = validateIndustrialScene(
    { ...scene, pipelines: [...scene.pipelines, pipeline] },
    { allowEmpty: true }
  )
  return { scene: next, id: pipeline.id }
}

export function removePipeline(scene, id) {
  const next = { ...scene, pipelines: scene.pipelines.filter((item) => item.id !== id) }
  return validateIndustrialScene(next, { allowEmpty: true })
}

export function findPlacement(scene, size, origin = [0, 0, 0]) {
  const reach = Math.max(...size) / 2
  const limitX = Math.max(0, scene.site.width / 2 - reach - 2)
  const limitZ = Math.max(0, scene.site.depth / 2 - reach - 2)
  const step = Math.max(STEP, Math.min(8, Math.round(Math.max(...size) / 2)))
  const xs = axisCandidates(limitX, step)
  const zs = axisCandidates(limitZ, step)
  const candidates = []
  for (const x of xs) {
    for (const z of zs) {
      candidates.push([x, z])
    }
  }
  candidates.sort((a, b) => distance(a, origin) - distance(b, origin))
  for (const [x, z] of candidates) {
    if (canPlace(scene, size, x, z)) {
      return [x, size[1] / 2, z]
    }
  }
  throw new IndustrialSceneError('site', 'placement')
}

function chooseMedium(scene, preferred) {
  if (scene.media.some((item) => item.id === preferred)) {
    return preferred
  }
  if (scene.media.some((item) => item.id === 'water')) {
    return 'water'
  }
  return scene.media[0]?.id ?? 'water'
}

function defaultPorts(type, size, medium) {
  const [width, height] = size
  const rim = (diameter = 0.4) => [
    { id: 'inlet', medium, direction: 'in', at: [-width / 2, height / 2, 0], diameter },
    { id: 'outlet', medium, direction: 'out', at: [width / 2, height / 2, 0], diameter }
  ]
  switch (type) {
    case 'basin':
    case 'filter':
      return rim(0.4)
    case 'circular-basin':
      return rim(0.5)
    case 'tank':
      return [
        { id: 'inlet', medium, direction: 'in', at: [0, height / 2, 0], diameter: 0.15 },
        { id: 'outlet', medium, direction: 'out', at: [width * 0.3, -height / 2 + 0.4, 0], diameter: 0.15 }
      ]
    case 'pump':
      return [
        { id: 'suction', medium, direction: 'in', at: [-width / 2, height * 0.2, 0], diameter: 0.3 },
        { id: 'discharge', medium, direction: 'out', at: [width / 2, height * 0.5, 0], diameter: 0.3 }
      ]
    case 'blower':
      return [
        { id: 'inlet', medium, direction: 'in', at: [-width / 2, height * 0.2, 0], diameter: 0.4 },
        { id: 'outlet', medium, direction: 'out', at: [width / 2, height * 0.33, 0], diameter: 0.4 }
      ]
    case 'valve':
      return [
        { id: 'inlet', medium, direction: 'in', at: [-width / 2, 0, 0], diameter: 0.2 },
        { id: 'outlet', medium, direction: 'out', at: [width / 2, 0, 0], diameter: 0.2 }
      ]
    case 'heat-exchanger':
      return [
        { id: 'tube-in', medium, direction: 'in', at: [-width / 2, height * 0.3, 0], diameter: 0.15 },
        { id: 'tube-out', medium, direction: 'out', at: [width / 2, height * 0.3, 0], diameter: 0.15 },
        { id: 'shell-in', medium, direction: 'in', at: [-width / 2, -height * 0.3, 0], diameter: 0.15 },
        { id: 'shell-out', medium, direction: 'out', at: [width / 2, -height * 0.3, 0], diameter: 0.15 }
      ]
    case 'cooling-tower':
      return [
        { id: 'inlet', medium, direction: 'in', at: [-width / 2, -height * 0.2, 0], diameter: 0.4 },
        { id: 'outlet', medium, direction: 'out', at: [width / 2, -height * 0.2, 0], diameter: 0.4 }
      ]
    default:
      return []
  }
}

function axisCandidates(limit, step) {
  const values = new Set([0])
  for (let value = step; value <= limit + 1e-9; value += step) {
    values.add(value)
    values.add(-value)
  }
  return [...values]
}

function distance([x, z], origin) {
  return Math.hypot(x - origin[0], z - origin[2])
}

function canPlace(scene, size, x, z) {
  const reach = Math.max(...size) / 2
  if (Math.abs(x) + reach > scene.site.width / 2 + 0.001 || Math.abs(z) + reach > scene.site.depth / 2 + 0.001) {
    return false
  }
  return scene.equipment.every((item) => {
    const overlapX = Math.abs(x - item.position[0]) < (size[0] + item.size[0]) / 2 + GAP
    const overlapZ = Math.abs(z - item.position[2]) < (size[2] + item.size[2]) / 2 + GAP
    return !overlapX || !overlapZ
  })
}

// 只用于测试/诊断：保证目录与 DSL 的设备族严格一致。
export const PALETTE_TYPES = Object.freeze(EQUIPMENT_PALETTE.map((item) => item.type))
export const DSL_EQUIPMENT_TYPES = Object.freeze([...EQUIPMENT_TYPES])
