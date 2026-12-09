/** asset-tree.mjs 的类型声明：页面只从这里消费规则，避免 .mjs 推断出过严的参数类型。 */

export interface AssetRow {
    id: string
    name: string
    [key: string]: unknown
}

export interface CategoryNode {
    id: string | number
    name?: string
    children?: CategoryNode[]
}

/**
 * 产品树节点就是产品本身：分类只是筛选字段，因此节点既没有分类层级，
 * 也不带 node_type/PROJECT 之类后端枚举标签。
 */
export interface ProductNode extends AssetRow { }

/** 级联选择器的一个分类节点：编号为字符串，有子分类时才带 children。 */
export interface CategoryTreeOption {
    value: string
    label: string
    children?: CategoryTreeOption[]
}

/** 设备列表请求参数；未选产品时返回 null，表示不应发请求。 */
export interface DeviceQueryParams {
    pageNo: number
    pageSize: number
    productId: string
    deviceName?: string
    categoryId?: string
    deviceStatus?: string
    /** 直接作为请求参数对象传给接口层。 */
    [key: string]: unknown
}

export interface DeviceQueryInput {
    productId?: string | number | null
    categoryId?: string | number | null
    keyword?: string | null
    deviceStatus?: string | null
    pageNo?: number
    pageSize?: number
}

/** 连接状态筛选的一项：`value` 是后端精确匹配的枚举名。 */
export interface DeviceConnectionOption {
    value: string
    label: string
}

export interface ProductSelectionState {
    productId: string
    deviceKeyword: string
    deviceCategoryId: string
    deviceConnectionStatus: string
}

export interface StatusTag {
    text: string
    type: 'success' | 'info' | 'warning' | 'danger'
}

export function toRows(list: unknown): AssetRow[]
export function categoryIdsOf(product: unknown): string[]
export function categoryScope(categories: unknown, categoryId: unknown): Set<string> | null
export function categoryTreeOptions(categories: unknown): CategoryTreeOption[]
export function productNodes(
    products: unknown,
    options?: { categoryIds?: Set<string> | null; keyword?: string | null }
): ProductNode[]
export function productTree(
    products: unknown,
    options?: { categoryIds?: Set<string> | null; keyword?: string | null }
): ProductNode[]
export function deviceQuery(input?: DeviceQueryInput): DeviceQueryParams | null
export const DEVICE_CONNECTION_OPTIONS: readonly DeviceConnectionOption[]
export function nextProductSelection(
    state: ProductSelectionState,
    productId: string
): ProductSelectionState
export function resolveTargetProduct(
    explicit: unknown,
    currentProductId?: string | number | null
): string
export function selectionWhenFiltered(
    products: unknown,
    productId?: string | null,
    options?: { keyword?: string | null }
): string
export function productCountLabel(visible: unknown, matched: unknown): string
export function deviceCountLabel(total: unknown): string
export function deviceStatusTag(status: unknown): StatusTag
export function deviceConnectionStatusTag(status: unknown): StatusTag
/** 设备时间统一格式：完整本地时间，兼容带时区 ISO 与 UTC 墙钟文本。 */
export function formatDeviceTime(value: unknown): string
/** 产品行副行：型号与默认协议，两者都缺时返回空串。 */
export function productSubtitle(row: unknown): string
/** 产品行设备统计：没有 devices 数组时返回 undefined，否则返回「在线 / 总数 在线」。 */
export function productDeviceStats(row: unknown): string | undefined
