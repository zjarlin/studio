export const COMPOSITION_LIMITS = Object.freeze({
  depth: 8,
  objects: 500,
  bytes: 4 * 1024 * 1024
})

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, min, max) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const fail = (path, message) => {
  throw new Error(`${path}: ${message}`)
}

/** 快照只允许有界 JSON；拒绝运行对象、循环引用和原型字段，不靠 stringify 静默丢值。 */
export function compositionJson(value) {
  const ancestors = new Set()
  let entries = 0
  function visit(item, path, depth) {
    if (++entries > 200000 || depth > 100) fail(path, 'JSON 结构超限')
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return
    if (typeof item === 'number' && Number.isFinite(item)) return
    if (!object(item) && !Array.isArray(item)) fail(path, '需要 JSON 数据')
    if (ancestors.has(item)) fail(path, 'JSON 循环引用')
    if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item)))
      fail(path, '需要普通对象')
    ancestors.add(item)
    for (const [key, child] of Object.entries(item)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key))
        fail(`${path}.${key}`, '保留字段')
      visit(child, `${path}.${key}`, depth + 1)
    }
    ancestors.delete(item)
  }
  visit(value, 'composition', 0)
  const json = JSON.stringify(value)
  if (new TextEncoder().encode(json).length > COMPOSITION_LIMITS.bytes)
    fail('composition', '快照超过 4 MiB')
  return JSON.parse(json)
}

export function validateAssetVersion(value) {
  if (
    !object(value) ||
    Object.keys(value).some((key) => !['id', 'revision'].includes(key)) ||
    typeof value.id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(value.id) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1
  )
    fail('assetVersion', '资产版本无效')
  return { id: value.id, revision: value.revision }
}

/** 内核仅验证组合结构；业务绑定与命令由消费方的 scene 适配器验证。 */
export function validateComposition(value, rootCode, validateDefinition, ancestors = []) {
  const path = [...ancestors, rootCode]
  if (ancestors.includes(rootCode)) fail(path.join(' → '), '循环包含')
  if (path.length > COMPOSITION_LIMITS.depth) fail(path.join(' → '), '组合深度超过 8')
  if (
    !object(value) ||
    value.version !== 1 ||
    Object.keys(value).some((key) => !['version', 'scene', 'definitions', 'portMappings'].includes(key))
  )
    fail(rootCode, '组合协议无效')
  const scene = value.scene
  if (
    !object(scene) ||
    scene.version !== 1 ||
    !finite(scene.width, 320, 8192) ||
    !finite(scene.height, 240, 8192) ||
    !Array.isArray(scene.nodes) ||
    !Array.isArray(scene.shapes) ||
    !Array.isArray(scene.connections) ||
    scene.nodes.length + scene.shapes.length > 500 ||
    scene.connections.length > 1000 ||
    Object.keys(scene).some(
      (key) => !['version', 'width', 'height', 'nodes', 'shapes', 'connections'].includes(key)
    )
  )
    fail(rootCode, '局部场景无效')
  if (!Array.isArray(value.definitions) || value.definitions.length > 500)
    fail(rootCode, '依赖目录无效')
  const codes = new Set()
  const definitions = value.definitions.map((definition) => {
    if (!object(definition) || codes.has(definition.code)) fail(rootCode, '依赖标识重复或无效')
    if (path.includes(definition.code)) fail([...path, definition.code].join(' → '), '循环包含')
    codes.add(definition.code)
    return validateDefinition(definition, path)
  })
  const ids = new Set()
  for (const item of [...scene.nodes, ...scene.shapes]) {
    if (
      !object(item) ||
      !id(item.id) ||
      ids.has(item.id) ||
      !finite(item.x, -8192, 8192) ||
      !finite(item.y, -8192, 8192) ||
      !finite(item.scale, 0.25, 8) ||
      !finite(item.rotation, -360, 360)
    )
      fail(rootCode, `对象 ${item?.id ?? '?'} 无效`)
    ids.add(item.id)
  }
  for (const node of scene.nodes) {
    if (!codes.has(node.symbol) || node.symbolSnapshot !== undefined)
      fail(`${rootCode}/${node.id}`, '依赖缺失或重复嵌入快照')
  }
  const used = new Set(scene.nodes.map((node) => node.symbol))
  if ([...codes].some((code) => !used.has(code))) fail(rootCode, '存在未使用的依赖')
  for (const line of scene.connections) {
    if (!object(line) || !id(line.id) || ids.has(line.id)) fail(rootCode, '连接标识无效')
    for (const endpoint of [line.from, line.to]) {
      const node = scene.nodes.find((item) => item.id === endpoint?.node)
      const definition = definitions.find((item) => item.code === node?.symbol)
      if (!definition?.ports.some((port) => port.id === endpoint.port))
        fail(`${rootCode}/${line.id}`, '连接端口缺失')
    }
    if (line.kind !== undefined || line.from.node === line.to.node)
      fail(`${rootCode}/${line.id}`, '暂不支持数据连接或自连')
    ids.add(line.id)
  }
  let expanded = scene.nodes.length + scene.shapes.length
  for (const node of scene.nodes) {
    const child = definitions.find((item) => item.code === node.symbol)
    if (child.composition) expanded += compositionObjectCount(child.composition)
  }
  if (expanded > COMPOSITION_LIMITS.objects) fail(path.join(' → '), '展开对象超过 500')
  const result = {
    version: 1,
    scene: compositionJson(scene),
    definitions,
    ...(value.portMappings !== undefined ? { portMappings: compositionJson(value.portMappings) } : {})
  }
  compositionPorts(result)
  return result
}

/** 公开端口只有一个来源；局部旋转缩放后的锚点及连接语义一起向外暴露。 */
export function compositionPorts(composition) {
  const mappings = composition.portMappings === undefined ? [] : composition.portMappings
  if (!Array.isArray(mappings) || mappings.length > 32) fail('portMappings', '公开端口最多 32 个')
  const names = new Set()
  const targets = new Set()
  return mappings.map((mapping, index) => {
    const path = `portMappings/${index}`
    if (
      !object(mapping) ||
      Object.keys(mapping).some((key) => !['id', 'node', 'port'].includes(key)) ||
      ![mapping.id, mapping.node, mapping.port].every(id) ||
      names.has(mapping.id)
    ) fail(path, '公开端口标识或映射无效')
    const target = JSON.stringify([mapping.node, mapping.port])
    if (targets.has(target)) fail(path, '同一内部端口不能重复公开')
    names.add(mapping.id)
    targets.add(target)
    const node = composition.scene.nodes.find((item) => item.id === mapping.node)
    const definition = composition.definitions.find((item) => item.code === node?.symbol)
    const port = definition?.ports.find((item) => item.id === mapping.port)
    if (!node || !port) fail(path, '内部端口不存在')
    const angle = node.rotation * Math.PI / 180
    return {
      ...port,
      id: mapping.id,
      x: node.x + node.scale * (port.x * Math.cos(angle) - port.y * Math.sin(angle)),
      y: node.y + node.scale * (port.x * Math.sin(angle) + port.y * Math.cos(angle))
    }
  })
}

export function validateCompositionPorts(composition, ports) {
  const expected = compositionPorts(composition)
  if (expected.length !== ports.length) fail('ports', '公开端口必须与映射一致')
  for (const target of expected) {
    const actual = ports.find((port) => port.id === target.id)
    if (
      !actual ||
      ['x', 'y'].some((key) => Math.abs(actual[key] - target[key]) > 0.000001) ||
      ['medium', 'direction', 'mechanical'].some((key) => actual[key] !== target[key])
    ) fail(`ports/${target.id}`, '公开端口的锚点及连接语义必须与内部端口一致')
  }
}

function compositionObjectCount(composition) {
  let count = composition.scene.nodes.length + composition.scene.shapes.length
  for (const node of composition.scene.nodes) {
    const child = composition.definitions.find((item) => item.code === node.symbol)
    if (child.composition) count += compositionObjectCount(child.composition)
  }
  return count
}
