export interface GraphNode {
  id: string
  type: string
  key?: string
  level?: string
  function?: string
  operator?: string
  value?: unknown
  target?: string
  style?: string
}

export interface GraphLink {
  from: string
  to: string
}

export interface LogicGraph {
  nodes: GraphNode[]
  links?: GraphLink[]
}

export interface GraphContext {
  samples?: Record<string, unknown[]>
  alarms?: { level?: string }[]
}

export interface GraphAction {
  kind: 'restyle' | 'visibility'
  target?: string
  style?: string
  active?: boolean
  visible?: boolean
}

export const NODE_TYPES: Record<string, string>
export function validateGraph(graph: LogicGraph): string[]
export function topoOrder(graph: LogicGraph): string[]
export function evaluateNode(
  node: GraphNode,
  inputs: unknown[][],
  context?: GraphContext
): unknown[]
export function evaluateGraph(
  graph: LogicGraph,
  context?: GraphContext
): { outputs: Record<string, unknown[]>; actions: GraphAction[] }
