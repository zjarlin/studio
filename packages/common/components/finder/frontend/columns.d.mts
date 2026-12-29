import type { FinderNode, FinderSlice } from './types'

/** 一栏默认每页条数（约一屏 16 行）。 */
export const FINDER_PAGE_SIZE: number

export function isExpandable(node: FinderNode): boolean
export function resolvePath(items: FinderNode[], path: readonly string[]): string[]
export function buildColumns(items: FinderNode[], path: readonly string[]): FinderSlice[]
export function selectAt(
  items: FinderNode[],
  path: readonly string[],
  depth: number,
  id: string
): string[]
/** 「向上」：回到上一级目录；已在根栏返回空路径。 */
export function upPath(items: FinderNode[], path: readonly string[]): string[]
export function moveSelection(
  items: FinderNode[],
  currentId: string | null,
  delta: number
): string | null
export function edgeSelection(items: FinderNode[], edge: 'first' | 'last'): string | null
/** Cmd+Delete（macOS）/ Delete（Windows）是否触发 Finder 删除。 */
export function isDeleteShortcut(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat'>
): boolean
export function descendSelection(items: FinderNode[], currentId: string | null): string | null
export function selectedNodes(items: FinderNode[], path: readonly string[]): FinderNode[]

/** 一栏的分页切片；页码越界收敛到 [1, pageCount]。 */
export function pageSlice(
  items: FinderNode[],
  page: number,
  size?: number
): {
  items: FinderNode[]
  page: number
  pageCount: number
  total: number
  start: number
  end: number
}

/** 某条目所在的页序号（1 起）；不在列表里为 0。 */
export function pageOf(items: FinderNode[], id: string, size?: number): number
