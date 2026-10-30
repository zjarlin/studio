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
export interface ProductNode extends AssetRow {}

export interface CategoryOption {
  value: string
  label: string
  name: string
}

export interface MenuItem {
  command: string
  label: string
  danger?: boolean
}

/** 设备列表请求参数；未选产品时返回 null，表示不应发请求。 */
export interface DeviceQueryParams {
  pageNo: number
  pageSize: number
  productId: string
  deviceName?: string
  categoryId?: string
  status?: string | number
  /** 直接作为请求参数对象传给接口层。 */
  [key: string]: unknown
}

export interface DeviceQueryInput {
  productId?: string | number | null
  categoryId?: string | number | null
  keyword?: string | null
  status?: string | number | null
  pageNo?: number
  pageSize?: number
}

export interface ProductSelectionState {
  productId: string
  deviceKeyword: string
  deviceCategoryId: string
}

export interface SampleRow {
  key: string
  value: string
  raw: unknown
  quality: string
  error: string
  ok: boolean
}

export interface StatusTag {
  text: string
  type: 'success' | 'info'
}

export function toRows(list: unknown): AssetRow[]
export function categoryIdsOf(product: unknown): string[]
export function categoryScope(categories: unknown, categoryId: unknown): Set<string> | null
export function categoryOptions(categories: unknown, depth?: number, output?: CategoryOption[]): CategoryOption[]
export function productNodes(
  products: unknown,
  options?: { categoryIds?: Set<string> | null; keyword?: string | null }
): ProductNode[]
export function productTree(
  products: unknown,
  options?: { categoryIds?: Set<string> | null; keyword?: string | null }
): ProductNode[]
export function deviceQuery(input?: DeviceQueryInput): DeviceQueryParams | null
export function nextProductSelection(
  state: ProductSelectionState,
  productId: string
): ProductSelectionState
export function productMenu(): MenuItem[]
export function resolveTargetProduct(
  explicit: unknown,
  currentProductId?: string | number | null
): string
export interface MenuPositionInput {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export interface MenuPosition {
  left: number
  top: number
}

export interface SampleSummary {
  type: 'success' | 'error' | 'info'
  text: string
}

export function clampMenuPosition(input?: MenuPositionInput): MenuPosition

/** 锚点矩形与滚动容器可见区域；锚点滚出可见区域时返回 null 表示该收起菜单。 */
export interface MenuAnchorInput {
  rect?: { left: number; top: number; width?: number; height?: number }
  offset?: { x?: number; y?: number }
  size?: { width: number; height: number }
  clip?: { left: number; top: number; right: number; bottom: number }
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export function anchorMenuPosition(input?: MenuAnchorInput): MenuPosition | null
export function selectionWhenFiltered(products: unknown, productId?: string | null): string
export function productCountLabel(visible: unknown, total: unknown): string
export function deviceCountLabel(total: unknown): string
export function sampleSummary(rows: unknown): SampleSummary
export function deviceStatusTag(status: unknown): StatusTag
export function sampleRows(samples: unknown): SampleRow[]
export function formatSampleValue(value: unknown): string
