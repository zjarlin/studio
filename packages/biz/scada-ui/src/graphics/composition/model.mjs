import { validateSymbolDefinition } from '../catalog.mjs'
import {
  configureSceneCompositionValidator,
  validateScene,
  nodeSymbol
} from '../scene-core.mjs'
import { compositionJson, compositionPorts } from '../../../../../common/canvas-kernel/src/composition/definition.mjs'

// 运行上下文尚未接入时必须显式处理，不将画面依赖悄悄改为实例私有状态。
const RUNTIME_FIELDS = [
  'binding',
  'eventBindings',
  'visibleWhen',
  'animations',
  'animationOrigin',
  'appearanceRules',
  'output',
  'input'
]
const clone = (value) => JSON.parse(JSON.stringify(value))

function selection(scene, ids) {
  const all = [...scene.nodes, ...(scene.shapes ?? [])]
  const chosen = new Set(ids ?? all.map((item) => item.id))
  for (const id of chosen) {
    if (!all.some((item) => item.id === id)) throw new Error(`selection/${id}: 对象不存在`)
  }
  return chosen
}

export function compositionDependencies(scene, ids) {
  const chosen = selection(scene, ids)
  const dependencies = []
  for (const section of ['nodes', 'shapes']) {
    for (const item of scene[section] ?? []) {
      if (!chosen.has(item.id)) continue
      for (const field of RUNTIME_FIELDS) {
        if (item[field] === undefined || (Array.isArray(item[field]) && !item[field].length))
          continue
        dependencies.push({
          path: `${section}/${item.id}/${field}`,
          kind: 'runtime',
          description: `${item.label || item.text || item.id} · ${field}：子实例运行映射尚未接入，需明确移除或取消保存`
        })
      }
      if (item.symbol?.startsWith('fbd-') || Object.hasOwn(item.config ?? {}, 'fbd')) {
        dependencies.push({
          path: `${section}/${item.id}/symbol`,
          kind: 'unsupported',
          description: `${item.id}：控制逻辑节点需保留在原画面，不能作为静态组合保存`
        })
      }
    }
  }
  for (const line of scene.connections) {
    const from = chosen.has(line.from.node)
    const to = chosen.has(line.to.node)
    if (from !== to || ((from || to) && line.kind === 'data')) {
      dependencies.push({
        path: `connections/${line.id}`,
        kind: line.kind === 'data' ? 'data' : 'external',
        ...(line.kind !== 'data' ? { endpoint: { ...(from ? line.from : line.to) } } : {}),
        description: `${line.id}：${line.from.node}.${line.from.port} → ${line.to.node}.${line.to.port}`
      })
    }
  }
  return dependencies
}

/** 拒绝归一化会静默删掉的数据，避免导入的未知字段以“保存成功”丢失。 */
function requirePreserved(before, after, path) {
  if (!before || typeof before !== 'object') return
  if (!after || typeof after !== 'object') throw new Error(`${path}: 字段不能完整保存`)
  for (const [key, value] of Object.entries(before)) {
    if (!(key in after)) throw new Error(`${path}/${key}: 不支持该字段`)
    if (value && typeof value === 'object') requirePreserved(value, after[key], `${path}/${key}`)
  }
}

export function validateCompositionScene(definition) {
  const result = validateSymbolDefinition(definition)
  function visit(symbol, path) {
    if (!symbol.composition) return
    const { scene, definitions } = symbol.composition
    const unresolved = compositionDependencies(scene)
    if (unresolved.length) throw new Error(`${path}/${unresolved[0].path}: 未处理运行依赖`)
    const normalized = validateScene(scene, definitions, { local: true })
    requirePreserved(scene, normalized, path)
    for (const dependency of definitions) {
      if (dependency.code.startsWith('custom_') && !dependency.assetVersion)
        throw new Error(`${path}/${dependency.code}: 缺少固定资产版本`)
      visit(dependency, `${path}/${dependency.code}`)
    }
    symbol.composition.scene = normalized
  }
  visit(result, result.code)
  return result
}

// 组合模型直接导入时也立即装配递归快照校验，避免调用顺序决定是否漏检。
configureSceneCompositionValidator(validateCompositionScene)

function bounds(item, width, height, minX = 0) {
  const radians = (item.rotation * Math.PI) / 180
  return [
    [minX, 0],
    [width, 0],
    [width, height],
    [minX, height]
  ].map(([x, y]) => ({
    x: item.x + item.scale * (x * Math.cos(radians) - y * Math.sin(radians)),
    y: item.y + item.scale * (x * Math.sin(radians) + y * Math.cos(radians))
  }))
}

/** 保存只生成新定义；选择、原节点与撤销栈均由工作区持有，不在这里改写。 */
export function createCompositionSymbol(input, catalog, options) {
  const scene = validateScene(input, catalog)
  const chosen = selection(scene, options.ids)
  if (!chosen.size) throw new Error('selection: 请至少选择一个对象')
  for (const section of ['nodes', 'shapes']) {
    for (const item of input[section] ?? []) {
      if (chosen.has(item.id))
        requirePreserved(
          item,
          scene[section].find((node) => node.id === item.id),
          `${section}/${item.id}`
        )
    }
  }
  const dependencies = compositionDependencies(scene, options.ids)
  const portMappings = options.portMappings ?? []
  if (!Array.isArray(portMappings)) throw new Error('portMappings: 需要公开端口映射列表')
  const removed = new Set(options.removeDependencies ?? [])
  for (const path of removed) {
    if (!dependencies.some((item) => item.path === path))
      throw new Error(`${path}: 移除项已失效，请重新确认`)
  }
  const unresolved = dependencies.find(
    (item) => item.kind === 'unsupported' || (
      !removed.has(item.path) &&
      !(item.kind === 'external' && portMappings.some(
        (mapping) => mapping?.node === item.endpoint.node && mapping?.port === item.endpoint.port
      ))
    )
  )
  if (unresolved) throw new Error(`${unresolved.path}: ${unresolved.description}`)
  const definitions = new Map()
  const nodes = scene.nodes
    .filter((node) => chosen.has(node.id))
    .map((node) => {
      const definition = validateSymbolDefinition(nodeSymbol(node, catalog))
      const previous = definitions.get(definition.code)
      if (previous && JSON.stringify(previous) !== JSON.stringify(definition))
        throw new Error(`${node.id}: 同一组合暂不支持同 code 的多个版本`)
      definitions.set(definition.code, definition)
      const result = clone(node)
      delete result.symbolSnapshot
      return result
    })
  const shapes = clone((scene.shapes ?? []).filter((shape) => chosen.has(shape.id)))
  for (const [section, objects] of [
    ['nodes', nodes],
    ['shapes', shapes]
  ]) {
    for (const item of objects) {
      for (const field of RUNTIME_FIELDS) {
        if (removed.has(`${section}/${item.id}/${field}`)) delete item[field]
      }
    }
  }
  const corners = [
    ...nodes.flatMap((node) => {
      const definition = definitions.get(node.symbol)
      return bounds(
        node,
        Math.max(144, definition.width),
        Math.max(145, definition.height + 26),
        -16
      )
    }),
    ...shapes.flatMap((shape) => bounds(shape, shape.width, shape.height))
  ]
  const left = Math.floor(Math.min(...corners.map((point) => point.x)))
  const top = Math.floor(Math.min(...corners.map((point) => point.y)))
  const width = Math.max(320, Math.ceil(Math.max(...corners.map((point) => point.x))) - left)
  const height = Math.max(240, Math.ceil(Math.max(...corners.map((point) => point.y))) - top)
  for (const item of [...nodes, ...shapes]) {
    item.x -= left
    item.y -= top
  }
  const connections = clone(
    scene.connections.filter(
      (line) =>
        chosen.has(line.from.node) &&
        chosen.has(line.to.node) &&
        !removed.has(`connections/${line.id}`)
    )
  )
  const composition = {
    version: 1,
    scene: { version: 1, width, height, nodes, shapes, connections },
    definitions: [...definitions.values()],
    ...(portMappings.length ? { portMappings: clone(portMappings) } : {})
  }
  const definition = {
    code: options.code,
    name: options.name,
    category: 'custom',
    width,
    height,
    parts: [
      {
        id: 'composition',
        d: `M 0 0 H ${width} V ${height} H 0 Z`,
        fill: 'none',
        stroke: 'outline',
        strokeWidth: 1
      }
    ],
    ports: compositionPorts(composition),
    signals: [],
    composition
  }
  compositionJson(definition)
  return validateCompositionScene(definition)
}
