import type { MarketGraph, MarketGraphEdge, MarketGraphNode } from './graph'

export const GRAPH_NODE_WIDTH = 184
export const GRAPH_NODE_HEIGHT = 58
export const GRAPH_COLUMN_GAP = 72
export const GRAPH_ROW_GAP = 22
export const GRAPH_CANVAS_PADDING = 28
export const GRAPH_MIN_CANVAS_WIDTH = 640
export const GRAPH_MIN_CANVAS_HEIGHT = 420
const EDGE_ANCHOR_GAP = 6

export interface GraphNodePosition {
  readonly x: number
  readonly y: number
  readonly centerX: number
  readonly centerY: number
}

export interface GraphLayout {
  readonly positions: ReadonlyMap<string, GraphNodePosition>
  readonly width: number
  readonly height: number
}

export interface RenderedGraphEdge extends MarketGraphEdge {
  readonly key: string
  readonly path: string
  readonly active: boolean
  readonly dimmed: boolean
}

export function edgeKey(edge: MarketGraphEdge): string {
  return `${edge.from}\u0000${edge.to}\u0000${edge.kind}`
}

export function computeGraphLayout(graph: MarketGraph): GraphLayout {
  const dependencies = new Map<string, string[]>()
  for (const node of graph.nodes) dependencies.set(node.id, [])
  for (const edge of graph.edges) dependencies.get(edge.from)?.push(edge.to)

  const layers = new Map<string, number>()
  const visiting = new Set<string>()
  const visit = (id: string): number => {
    const known = layers.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) return 0
    visiting.add(id)
    let layer = 0
    for (const dependency of dependencies.get(id) ?? []) {
      if (!dependencies.has(dependency)) continue
      layer = Math.max(layer, visit(dependency) + 1)
    }
    visiting.delete(id)
    layers.set(id, layer)
    return layer
  }
  for (const node of graph.nodes) visit(node.id)

  const columns = new Map<number, MarketGraphNode[]>()
  for (const node of graph.nodes) {
    const layer = layers.get(node.id) ?? 0
    const column = columns.get(layer) ?? []
    column.push(node)
    columns.set(layer, column)
  }

  const layerCount = Math.max(1, ...[...columns.keys()], 1)
  const rowCount = Math.max(1, ...[...columns.values()].map((nodes) => nodes.length))
  const contentWidth =
    GRAPH_CANVAS_PADDING * 2 +
    layerCount * GRAPH_NODE_WIDTH +
    Math.max(0, layerCount - 1) * GRAPH_COLUMN_GAP
  const contentHeight =
    GRAPH_CANVAS_PADDING * 2 +
    rowCount * GRAPH_NODE_HEIGHT +
    Math.max(0, rowCount - 1) * GRAPH_ROW_GAP
  const width = Math.max(GRAPH_MIN_CANVAS_WIDTH, contentWidth)
  const height = Math.max(GRAPH_MIN_CANVAS_HEIGHT, contentHeight)
  const offsetX = (width - contentWidth) / 2 + GRAPH_CANVAS_PADDING
  const offsetY = (height - contentHeight) / 2 + GRAPH_CANVAS_PADDING

  const positions = new Map<string, GraphNodePosition>()
  for (const [layer, nodes] of columns) {
    nodes.forEach((node, index) => {
      const x = offsetX + layer * (GRAPH_NODE_WIDTH + GRAPH_COLUMN_GAP)
      const y = offsetY + index * (GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP)
      positions.set(node.id, {
        x,
        y,
        centerX: x + GRAPH_NODE_WIDTH / 2,
        centerY: y + GRAPH_NODE_HEIGHT / 2,
      })
    })
  }
  return { positions, width, height }
}

export function computeRenderedEdges(
  graph: MarketGraph,
  layout: GraphLayout,
  activeEdgeKeys: ReadonlySet<string>,
  hasSelection: boolean,
): RenderedGraphEdge[] {
  const result: RenderedGraphEdge[] = []
  for (const edge of graph.edges) {
    const from = layout.positions.get(edge.from)
    const to = layout.positions.get(edge.to)
    if (!from || !to) continue

    const dx = to.centerX - from.centerX
    const dy = to.centerY - from.centerY
    let startX = from.centerX
    let startY = from.centerY
    let endX = to.centerX
    let endY = to.centerY
    if (Math.abs(dx) * GRAPH_NODE_HEIGHT >= Math.abs(dy) * GRAPH_NODE_WIDTH) {
      const direction = dx >= 0 ? 1 : -1
      startX = from.centerX + direction * (GRAPH_NODE_WIDTH / 2 + EDGE_ANCHOR_GAP)
      endX = to.centerX - direction * (GRAPH_NODE_WIDTH / 2 + EDGE_ANCHOR_GAP)
    } else {
      const direction = dy >= 0 ? 1 : -1
      startY = from.centerY + direction * (GRAPH_NODE_HEIGHT / 2 + EDGE_ANCHOR_GAP)
      endY = to.centerY - direction * (GRAPH_NODE_HEIGHT / 2 + EDGE_ANCHOR_GAP)
    }
    const horizontal = endX - startX
    const curve = Math.max(24, Math.min(96, Math.abs(horizontal) * 0.45))
    const path =
      Math.abs(horizontal) < 1
        ? `M ${startX} ${startY} L ${endX} ${endY}`
        : `M ${startX} ${startY} C ${startX + (horizontal >= 0 ? curve : -curve)} ${startY}, ${endX - (horizontal >= 0 ? curve : -curve)} ${endY}, ${endX} ${endY}`

    const key = edgeKey(edge)
    const active = activeEdgeKeys.has(key)
    result.push({
      ...edge,
      key,
      path,
      active,
      dimmed: hasSelection && !active,
    })
  }
  return result
}
