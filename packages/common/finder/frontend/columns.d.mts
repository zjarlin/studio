import type { FinderNode, FinderSlice } from './types'

export function isExpandable(node: FinderNode): boolean
export function resolvePath(items: FinderNode[], path: readonly string[]): string[]
export function buildColumns(items: FinderNode[], path: readonly string[]): FinderSlice[]
export function selectAt(
  items: FinderNode[],
  path: readonly string[],
  depth: number,
  id: string
): string[]
export function moveSelection(
  items: FinderNode[],
  currentId: string | null,
  delta: number
): string | null
export function edgeSelection(items: FinderNode[], edge: 'first' | 'last'): string | null
export function descendSelection(items: FinderNode[], currentId: string | null): string | null
export function selectedNodes(items: FinderNode[], path: readonly string[]): FinderNode[]
