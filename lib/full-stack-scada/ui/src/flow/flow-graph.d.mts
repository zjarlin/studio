export type FlowNodeType =
  | 'INJECT'
  | 'INTERVAL'
  | 'CONDITION'
  | 'FUNCTION'
  | 'DEVICE_READ'
  | 'DEVICE_WRITE'
  | 'DELAY'
  | 'LOG'
  | 'WS_OUT'
  | 'SCREEN_ACTION'

export interface FlowNodeField {
  key: string
  label: string
  kind: 'text' | 'number' | 'select' | 'textarea'
  placeholder?: string
  options?: string[]
}

export interface FlowNodeDefinition {
  label: string
  category: string
  color: string
  inputs: string[]
  outputs: string[]
  fields: FlowNodeField[]
}

export interface FlowNode {
  nodeId: string
  type: FlowNodeType
  name: string
  positionX: number
  positionY: number
  config: Record<string, unknown>
}

export interface FlowConnection {
  connectionId: string
  fromNodeId: string
  fromPort: string
  toNodeId: string
  toPort: string
}

export interface FlowDocument {
  version: number
  nodes: FlowNode[]
  connections: FlowConnection[]
  variables: unknown[]
}

export interface FlowPoint {
  x: number
  y: number
}

export interface FlowPortHit {
  nodeId: string
  port: string
  distance: number
}

export const FLOW_NODE_TYPES: Record<string, FlowNodeType>
export const FLOW_CATEGORIES: Array<{ value: string; label: string }>
export const FLOW_NODE_CATALOG: Record<string, FlowNodeDefinition>
export const FLOW_NODE_SIZE: { width: number; height: number }

export function portPosition(node: FlowNode, port: string): FlowPoint
export function connectionPath(from: FlowNode, to: FlowNode): string
export function nodeFields(type: string): FlowNodeField[]
export function nodeLabel(type: string): string
export function nextNodeId(type: string): string
export function connectionKey(
  fromNodeId: string,
  fromPort: string,
  toNodeId: string,
  toPort: string
): string
export function createNode(
  type: FlowNodeType,
  options?: {
    nodeId?: string
    name?: string
    x?: number
    y?: number
    config?: Record<string, unknown>
  }
): FlowNode
export function emptyFlowDocument(): FlowDocument
export function normalizeFlowDocument(document: unknown): FlowDocument
export function validateFlowDocument(document: FlowDocument): string[]
export function moveNode(document: FlowDocument, nodeId: string, x: number, y: number): FlowDocument
export function updateNodeConfig(
  document: FlowDocument,
  nodeId: string,
  patch: Record<string, unknown>
): FlowDocument
export function renameNode(document: FlowDocument, nodeId: string, name: string): FlowDocument
export function addConnection(
  document: FlowDocument,
  fromNodeId: string,
  fromPort: string,
  toNodeId: string,
  toPort: string
): { document: FlowDocument; error: string | null }
export function removeNode(document: FlowDocument, nodeId: string): FlowDocument
export function removeConnection(document: FlowDocument, connectionId: string): FlowDocument
export function nearestPort(
  document: FlowDocument,
  x: number,
  y: number,
  radius?: number
): FlowPortHit | null
export function flowConnectionPaths(
  document: FlowDocument
): Array<{ connectionId: string; path: string }>

export function applyAutoLayout(
  document: FlowDocument,
  options?: {
    direction?: 'TB' | 'LR'
    nodeWidth?: number
    nodeHeight?: number
    gapX?: number
    gapY?: number
    layerGap?: number
    margin?: number
  }
): FlowDocument
