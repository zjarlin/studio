// 为渲染建立独立实例路径；坏依赖只替换当前分支，源定义和其它实例不变。
export function compositionLayers(scene, catalog, options = {}) {
  const layers = []
  const parents = new Map()
  const issues = []
  let count = 0
  function placeholder(node, path, reason) {
    issues.push({ nodeId: node.id, path: path.join('/'), reason })
    const previous = node.symbolSnapshot
    node.symbolSnapshot = {
      code: node.symbol,
      name: node.label || node.symbol,
      category: 'diagnostic',
      width: previous?.width ?? 160,
      height: previous?.height ?? 80,
      ports: previous?.ports ?? [],
      signals: [],
      parts: [{ id: 'unavailable', text: '!', x: 30, y: 50, fontSize: 32, fill: 'warm' }]
    }
  }
  function visit(source, definitions, parentId, path, codes) {
    const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    if (
      !source ||
      !Array.isArray(source.nodes) ||
      !Array.isArray(source.connections) ||
      !Array.isArray(definitions) ||
      (source.shapes !== undefined && !Array.isArray(source.shapes))
    ) {
      return 'invalidComposition'
    }
    const objects = [...source.nodes, ...(source.shapes ?? [])]
    if (
      objects.some((item) => !record(item) || typeof item.id !== 'string' || !item.id) ||
      new Set(objects.map((item) => item.id)).size !== objects.length ||
      definitions.some((item) => !record(item) || typeof item.code !== 'string') ||
      source.connections.some(
        (line) =>
          !record(line) || typeof line.id !== 'string' || !record(line.from) || !record(line.to)
      )
    ) {
      return 'invalidComposition'
    }
    const objectCount = source.nodes.length + (source.shapes?.length ?? 0)
    if (parentId && count + objectCount > 500) return 'budget'
    if (parentId) count += objectCount
    const ids = new Map(
      [...source.nodes, ...(source.shapes ?? [])].map((item) => [
        item.id,
        parentId ? JSON.stringify([...path, item.id]) : item.id
      ])
    )
    const local = {
      ...source,
      nodes: source.nodes.map((node) => ({
        ...node,
        id: ids.get(node.id),
        symbolSnapshot: node.symbolSnapshot ?? definitions.find((item) => item.code === node.symbol)
      })),
      shapes: (source.shapes ?? []).map((shape) => ({ ...shape, id: ids.get(shape.id) })),
      connections: source.connections.map((line) => ({
        ...line,
        id: parentId ? JSON.stringify([...path, line.id]) : line.id,
        from: { ...line.from, node: ids.get(line.from?.node) },
        to: { ...line.to, node: ids.get(line.to?.node) }
      }))
    }
    layers.push({ scene: local, catalog: definitions, parentId })
    for (const object of [...local.nodes, ...local.shapes]) {
      if (parentId) parents.set(object.id, parentId)
    }
    for (const [index, node] of local.nodes.entries()) {
      const nodePath = [...path, source.nodes[index].id]
      const symbol = node.symbolSnapshot
      if (!symbol) {
        placeholder(node, nodePath, 'missingDefinition')
        continue
      }
      if (
        parentId &&
        symbol.component &&
        options.hasComponent &&
        !options.hasComponent(symbol.component.key)
      ) {
        placeholder(node, nodePath, 'missingComponent')
        continue
      }
      if (!symbol.composition) continue
      if (codes.includes(symbol.code)) {
        placeholder(node, nodePath, 'cycle')
        continue
      }
      if (codes.length >= 8) {
        placeholder(node, nodePath, 'depth')
        continue
      }
      const reason = visit(
        symbol.composition.scene,
        symbol.composition.definitions,
        node.id,
        nodePath,
        [...codes, symbol.code]
      )
      if (reason) placeholder(node, nodePath, reason)
    }
    local.connections = local.connections.filter((line, index) => {
      const valid = [line.from, line.to].every((endpoint) => {
        const object = [...local.nodes, ...local.shapes].find((item) => item.id === endpoint.node)
        return (
          object &&
          (line.kind === 'data' ||
            object.symbolSnapshot?.ports?.some((port) => port.id === endpoint.port))
        )
      })
      if (!valid)
        issues.push({
          nodeId: line.id,
          path: [...path, source.connections[index].id].join('/'),
          reason: 'missingPort'
        })
      return valid
    })
    return undefined
  }
  const reason = visit(scene, catalog, undefined, [], [])
  if (reason) issues.push({ nodeId: '', path: '/', reason })
  return { layers, parents, issues }
}

// 等比缩放与旋转按父到子组合，供既有 DOM 覆盖层使用。
export function compositionGeometry(node, objects, parents) {
  const own = objects.get(node.id)
  let result = {
    x: own?.x ?? node.x,
    y: own?.y ?? node.y,
    scale: own?.scaleX ?? node.scale,
    rotation: own?.rotation ?? node.rotation
  }
  let parent = parents.get(node.id)
  while (parent) {
    const group = objects.get(parent)
    if (!group) break
    const angle = ((group.rotation ?? 0) * Math.PI) / 180
    const scale = group.scaleX ?? 1
    const { x, y } = result
    result = {
      x: (group.x ?? 0) + scale * (x * Math.cos(angle) - y * Math.sin(angle)),
      y: (group.y ?? 0) + scale * (x * Math.sin(angle) + y * Math.cos(angle)),
      scale: result.scale * scale,
      rotation: result.rotation + (group.rotation ?? 0)
    }
    parent = parents.get(parent)
  }
  return result
}
