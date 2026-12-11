import {
    PAGE_LAYOUT_CODES,
    PAGE_WIDGET_SYMBOLS,
    usesCrudLayoutRegions
} from '@scada-widgets/plugins/page-widgets/page-widgets.mjs'
import type { NodeDataRequest } from '@zjarlin/canvas-kernel/plugin/types'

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
    part: 'tree' | 'filter' | 'query' | 'table' | 'form'
    child: string
    view: LayoutChildNode
}

const PART_SYMBOLS: Record<LayoutChild['part'], string> = {
    tree: PAGE_WIDGET_SYMBOLS.categoryTree,
    filter: PAGE_WIDGET_SYMBOLS.filterBar,
    query: PAGE_WIDGET_SYMBOLS.queryBar,
    table: PAGE_WIDGET_SYMBOLS.assetTable,
    form: PAGE_WIDGET_SYMBOLS.assetForm
}

const PART_SUFFIX: Record<LayoutChild['part'], string> = {
    tree: 'tree',
    filter: 'filter',
    query: 'query',
    table: 'table',
    form: 'form'
}

function listOf(config: Record<string, unknown>, key: string) {
    const value = config[key]
    return Array.isArray(value) ? value : []
}

/**
 * 按布局节点的图元类型决定它包含哪些区域。
 *
 * 筛选栏默认**不进**布局：既有画面一打开就多一行输入框，是没人要求的布局变化。
 * 想用的人把 `showFilter` 打开（属性面板的一个开关），区域才出现。
 */
export function layoutParts(
    symbol: string,
    config: Record<string, unknown> = {}
): LayoutChild['part'][] {
    const filter: LayoutChild['part'][] = config.showFilter === true ? ['filter'] : []
    if (symbol === PAGE_WIDGET_SYMBOLS.crudLayout) {
        return usesCrudLayoutRegions(config) ? [] : [...filter, 'query', 'table', 'form']
    }
    if (symbol === PAGE_WIDGET_SYMBOLS.splitLayout) {
        return ['tree', ...filter, 'query', 'table', 'form']
    }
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
    // 从布局节点往下传的三项**不是**布局自己用的，而是子控件的配置：
    //
    // | 键 | 谁读 | 漏了会怎样 |
    // | --- | --- | --- |
    // | `rowKey` | `DataTable` 认行 | 行主键按 `id` 兜底，主键不是 `id` 的登记选中态会错行 |
    // | `treeParentKey` | `DataTable` 收父子 | 树表退化成平铺，「部门」这种自引用表看不层级 |
    // | `writePath` | `AssetForm` / `pageDataProvider` 写侧 | 写动作回落 `runtime-crud`，绕过业务端点的不变量 |
    // | `base` | `pageDataProvider` 取数 / `saveAsset` | 登记的静态过滤被节点手写覆盖，或反过来；两条渲染路径读到不同的行 |
    //
    // 这四项都写在**布局节点**上（属性面板只给布局暴露它们，子控件不可见），
    // 不往下传就是「面板里配了、运行时没生效」。
    //
    // `base` 是最后加上的那一位，加它之前这里**只手传三个键**：于是节点上写的
    // `base`（「这一页要看回收站」`{deleted: 1}`）永远到不了表格子控件，
    // 而子控件拿不到它就会去用登记里那一条 —— 面板里配了、运行时按登记的走，
    // 界面不报错、行数也对，只是「配的那句没生效」。
    const inherited: Record<string, unknown> = {}
    for (const key of ['rowKey', 'treeParentKey', 'writePath', 'base', 'requiredOnly'] as const) {
        if (config[key] !== undefined) inherited[key] = config[key]
    }
    return layoutParts(node.symbol, config).map((part) => {
        const id = node.id + '::' + PART_SUFFIX[part]
        const shared: Record<string, unknown> = { source, ...inherited }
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
        if (part === 'filter') {
            return {
                nodeId: node.id,
                part,
                child: id,
                view: {
                    id,
                    symbol: PART_SYMBOLS.filter,
                    config: {
                        ...shared,
                        // 分类来源默认跟列表同源；布局里左树是产品，但「筛设备按设备分类」才是对的，
                        // 所以只有显式配了 filterCategorySource 才改（不拿树来源顶替）。
                        categorySource: String(config.filterCategorySource ?? source),
                        keywordPlaceholder: String(config.filterKeywordPlaceholder ?? ''),
                        showKeyword: config.showFilterKeyword !== false,
                        showCategory: config.showFilterCategory !== false,
                        showManage: config.showFilterManage !== false,
                        manageAction: String(config.filterManageAction ?? 'category-manage'),
                        debounce: config.filterDebounce ?? 300,
                        // 标题交给布局的面板，子控件不再写一层。
                        title: ''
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
