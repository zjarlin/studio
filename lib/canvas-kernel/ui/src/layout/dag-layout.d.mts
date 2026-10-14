export type DagDirection = 'TB' | 'LR'

export interface DagNode {
  id: string
  width?: number
  height?: number
}

export interface DagEdge {
  from: string
  to: string
}

export interface DagGraph {
  nodes: DagNode[]
  edges: DagEdge[]
}

export interface DagLayoutOptions {
  direction?: DagDirection
  nodeWidth?: number
  nodeHeight?: number
  gapX?: number
  gapY?: number
  layerGap?: number
  margin?: number
}

export interface DagLayoutResult {
  positions: Record<string, { x: number; y: number }>
}

export function layoutDag(graph: DagGraph, options?: DagLayoutOptions): DagLayoutResult
