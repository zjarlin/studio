// 有向无环图（DAG）自动布局：纯函数，零第三方依赖，与 DOM/Leafer/后端无关。
// 输入节点与有向边，输出每个节点的确定性坐标；同一图同一结果，且与输入顺序无关。
// 分层用 Kahn 拓扑，层内用一次重心（barycenter）排序以减少连线交叉。

const DEFAULT_OPTIONS = {
  direction: 'TB',
  nodeWidth: 156,
  nodeHeight: 64,
  gapX: 48,
  gapY: 40,
  layerGap: 120,
  margin: 40,
}

function normalizeOptions(options = {}) {
  const merged = { ...DEFAULT_OPTIONS, ...options }
  if (merged.direction !== 'TB' && merged.direction !== 'LR') {
    throw new Error(`自动布局方向只支持 TB 或 LR，收到：${merged.direction}`)
  }
  for (const key of ['nodeWidth', 'nodeHeight', 'gapX', 'gapY', 'layerGap', 'margin']) {
    const value = merged[key]
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`自动布局参数 ${key} 必须是非负有限数，收到：${value}`)
    }
  }
  return merged
}

/** 拓扑分层：无入边的节点为第 0 层；存在环时抛错，不返回半成品。 */
function assignLayers(nodes, edges) {
  const indegree = new Map(nodes.map((node) => [node.id, 0]))
  const outgoing = new Map(nodes.map((node) => [node.id, []]))
  for (const edge of edges) {
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1)
    outgoing.get(edge.from)?.push(edge.to)
  }
  const layer = new Map()
  const queue = nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id)
  for (const id of queue) {
    layer.set(id, 0)
  }
  let head = 0
  let visited = 0
  while (head < queue.length) {
    const id = queue[head]
    head += 1
    visited += 1
    for (const next of outgoing.get(id) ?? []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, (layer.get(id) ?? 0) + 1))
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) {
        queue.push(next)
      }
    }
  }
  if (visited !== nodes.length) {
    throw new Error('自动布局要求有向无环图，检测到环')
  }
  return layer
}

/**
 * 主入口：返回 { positions: { nodeId: {x,y} } }。
 * 层内排序用一次重心迭代：按上游父节点的平均层内序排列，稳定处理并列。
 */
export function layoutDag(graph, options = {}) {
  const settings = normalizeOptions(options)
  const nodes = graph?.nodes ?? []
  const edges = graph?.edges ?? []
  if (nodes.length === 0) {
    return { positions: {} }
  }
  const ids = new Set(nodes.map((node) => node.id))
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      throw new Error(`自动布局连线端点不存在：${edge.from} -> ${edge.to}`)
    }
  }

  const layer = assignLayers(nodes, edges)
  const incoming = new Map(nodes.map((node) => [node.id, []]))
  for (const edge of edges) {
    incoming.get(edge.to)?.push(edge.from)
  }

  // 按层聚合，层内先按节点 id 稳定排序，保证输入顺序无关。
  const layers = []
  for (const node of nodes) {
    const index = layer.get(node.id)
    ;(layers[index] ??= []).push(node.id)
  }
  for (const group of layers) {
    group?.sort()
  }

  // 一次重心迭代：每个节点的排序键 = 上游父节点在各自层内的平均序；无上游保持原序。
  const orderInLayer = new Map()
  const trackOrder = () => {
    layers.forEach((group, index) => {
      group?.forEach((id, position) => orderInLayer.set(id, { layer: index, position }))
    })
  }
  trackOrder()
  layers.forEach((group, index) => {
    if (!group || index === 0) {
      return
    }
    const ranked = group
      .map((id) => {
        const parents = incoming.get(id) ?? []
        const positions = parents
          .map((parent) => orderInLayer.get(parent))
          .filter((entry) => entry && entry.layer < index)
          .map((entry) => entry.position)
        const barycenter = positions.length
          ? positions.reduce((sum, value) => sum + value, 0) / positions.length
          : orderInLayer.get(id).position
        return { id, barycenter }
      })
      .sort((left, right) => left.barycenter - right.barycenter || left.id.localeCompare(right.id))
    layers[index] = ranked.map((entry) => entry.id)
  })
  trackOrder()

  const { direction, nodeWidth, nodeHeight, gapX, gapY, layerGap, margin } = settings
  const positions = {}
  // 每层节点数不同，按最大层宽/层高居中，保证整体视觉居中且确定性。
  const maxCount = layers.reduce((max, group) => Math.max(max, group?.length ?? 0), 0)
  layers.forEach((group, layerIndex) => {
    if (!group) {
      return
    }
    group.forEach((id, index) => {
      if (direction === 'TB') {
        // 同层横向排列，按最大层宽居中。
        const offset = ((maxCount - group.length) * (nodeWidth + gapX)) / 2
        positions[id] = {
          x: Math.round(margin + offset + index * (nodeWidth + gapX)),
          y: Math.round(margin + layerIndex * (nodeHeight + layerGap)),
        }
      } else {
        // LR：同层纵向排列，按最大层高居中。
        const offset = ((maxCount - group.length) * (nodeHeight + gapY)) / 2
        positions[id] = {
          x: Math.round(margin + layerIndex * (nodeWidth + layerGap)),
          y: Math.round(margin + offset + index * (nodeHeight + gapY)),
        }
      }
    })
  })
  return { positions }
}
