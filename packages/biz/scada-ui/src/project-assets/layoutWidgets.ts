import type { NodeDataRequest } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import {
  PAGE_LAYOUT_CODES,
  PAGE_WIDGET_SYMBOLS
} from '../plugins/page-widgets/page-widgets.mjs'

// 布局图元里的子控件（树/查询/表格/表单）不在画面节点表里，但它们与平铺控件是同一批组件。
// 这里把「布局节点 + 区域」映射成一个稳定的子控件 ID，交给同一套 pageDataProvider 处理——
// 布局层只负责分栏与区域，取数、联动、增删改查全部复用既有实现，不再维护第二套状态机。

export interface LayoutChildNode {
  id: string
  symbol: string
  config?: Record<string, unknown>
}

export interface LayoutChild {
  nodeId: string
  part: 'tree' | 'query' | 'table' | 'form'
  child: string
  view: LayoutChildNode
}

const PART_SYMBOLS: Record<LayoutChild['part'], string> = {
  tree: PAGE_WIDGET_SYMBOLS.categoryTree,
  query: PAGE_WIDGET_SYMBOLS.queryBar,
  table: PAGE_WIDGET_SYMBOLS.assetTable,
  form: PAGE_WIDGET_SYMBOLS.assetForm
}

const PART_SUFFIX: Record<LayoutChild['part'], string> = {
  tree: 'tree',
  query: 'query',
  table: 'table',
  form: 'form'
}

function listOf(config: Record<string, unknown>, key: string) {
  const value = config[key]
  return Array.isArray(value) ? value : []
}

/** 按布局节点的图元类型决定它包含哪些区域。 */
export function layoutParts(symbol: string): LayoutChild['part'][] {
  if (symbol === PAGE_WIDGET_SYMBOLS.crudLayout) return ['query', 'table', 'form']
  if (symbol === PAGE_WIDGET_SYMBOLS.splitLayout) return ['tree', 'query', 'table', 'form']
  return []
}

/**
 * 布局节点 → 子控件节点表。
 * 子控件 ID 形如 `layout-id::tree`：稳定、可读，并且不会与本画面其他节点重名。
 */
export function layoutChildNodes(node: {
  id: string
  symbol: string
  config?: Record<string, unknown>
}): LayoutChild[] {
  const config = node.config ?? {}
  const source = String(config.source ?? (node.symbol === PAGE_WIDGET_SYMBOLS.splitLayout ? 'device' : 'product'))
  const leftTitle = String(config.leftTitle ?? '产品')
  const title = String(config.title ?? config.mainTitle ?? '设备列表')
  return layoutParts(node.symbol).map((part) => {
    const id = node.id + '::' + PART_SUFFIX[part]
    const shared: Record<string, unknown> = { source }
    if (part === 'tree') {
      return {
        nodeId: node.id,
        part,
        child: id,
        view: {
          id,
          symbol: PAGE_WIDGET_SYMBOLS.categoryTree,
          config: {
            source: config.treeSource ?? 'product',
            title: leftTitle,
            showCount: config.showCount !== false,
            // 布局里的树只负责选产品，真正被过滤的是同布局的表格子控件：
            // 宿主据 linkSource 找目标表，刷新/重置/选中都按这张表的来源判断。
            linkSource: node.id + '::table',
            tree: listOf(config, 'tree')
          }
        }
      }
    }
    if (part === 'query') {
      return {
        nodeId: node.id,
        part,
        child: id,
        view: { id, symbol: PART_SYMBOLS.query, config: { ...shared, queryFields: listOf(config, 'queryFields'), title: '' } }
      }
    }
    if (part === 'table') {
      return {
        nodeId: node.id,
        part,
        child: id,
        view: {
          id,
          symbol: PART_SYMBOLS.table,
          config: {
            ...shared,
            title,
            columns: listOf(config, 'columns'),
            actions: listOf(config, 'actions'),
            pagination: config.pagination !== false,
            rowIndex: config.rowIndex !== false
          }
        }
      }
    }
    return { nodeId: node.id, part, child: id, view: { id, symbol: PART_SYMBOLS.form, config: shared } }
  })
}

/** 画面里所有布局节点的子控件表（供 pageDataProvider 登记）。 */
export function collectLayoutChildren(
  nodes: Array<{ id: string; symbol: string; config?: Record<string, unknown> }>
): LayoutChildNode[] {
  return nodes
    .filter((node) => PAGE_LAYOUT_CODES.includes(node.symbol))
    .flatMap((node) => layoutChildNodes(node).map((item) => item.view))
}

/**
 * 把布局内部上抛的请求改写成对应子控件的请求。
 * 返回 undefined 表示不是布局内部请求，交给原路径处理。
 */
export function layoutChildRequest(payload: NodeDataRequest): NodeDataRequest | undefined {
  const params = payload.params
  const part = String(params?.part ?? '') as LayoutChild['part']
  const child = String(params?.child ?? '')
  if (!part || !child) return undefined
  const next: Record<string, unknown> = { ...params }
  delete next.part
  delete next.child
  return { nodeId: child, kind: payload.kind, params: next }
}

/** 读取页面控件状态（pageDataProvider 已按子控件 ID 维护）。 */
export function layoutChildData(
  children: LayoutChildNode[],
  state: Record<string, Record<string, unknown>>
) {
  const result: Record<string, Record<string, unknown>> = {}
  for (const child of children) {
    const current = state[child.id]
    if (current) result[child.id] = current
  }
  return result
}
