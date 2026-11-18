import type { ColumnNode, ColumnSlice } from './types'

export function isExpandable(node: ColumnNode): boolean
export function resolvePath(items: ColumnNode[], path: readonly string[]): string[]
export function buildColumns(items: ColumnNode[], path: readonly string[]): ColumnSlice[]
export function selectAt(
  items: ColumnNode[],
  path: readonly string[],
  depth: number,
  id: string
): string[]
export function moveSelection(
  items: ColumnNode[],
  currentId: string | null,
  delta: number
): string | null
export function edgeSelection(items: ColumnNode[], edge: 'first' | 'last'): string | null
export function descendSelection(items: ColumnNode[], currentId: string | null): string | null
export function selectedNodes(items: ColumnNode[], path: readonly string[]): ColumnNode[]
