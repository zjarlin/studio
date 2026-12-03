/** 图元矩阵的搜索与分页；实现在 symbol-page.mjs。 */
import type { SymbolListItem, SymbolListSection } from './symbol-library-types.ts'

/** 每页可选条数。 */
export declare const SYMBOL_MATRIX_PAGE_SIZES: number[]
/** 默认每页条数。 */
export declare const SYMBOL_MATRIX_PAGE_SIZE: number

/** 关键词是否命中名称、标识、分类或设备族（键与展示名都算）。 */
export declare function matchesSymbolKeyword(item: SymbolListItem, keyword: string): boolean

/** 按关键词筛条目；空关键词原样返回。 */
export declare function filterSymbolItems(
  items: readonly SymbolListItem[],
  keyword: string
): SymbolListItem[]

/** 小节 → 渲染顺序的条目表（分类顺序 → 设备族顺序 → 条目顺序）。 */
export declare function flattenSections(sections: readonly SymbolListSection[]): SymbolListItem[]

/** 一页的结构：本页的小节（含 `count` 为该分类筛选后的总数）与页码信息。 */
export interface SymbolMatrixPage {
  /** 本页条目，顺序与列表渲染顺序一致。 */
  items: SymbolListItem[]
  sections: SymbolListSection[]
  /** 收敛后的页码。 */
  page: number
  pageCount: number
  total: number
  /** 1 起的条目区间；空列表时两个都是 0。 */
  start: number
  end: number
}

/** 分组小节 → 当前页；页码越界自动收敛，空列表仍是一页。 */
export declare function pageSections(
  sections: readonly SymbolListSection[],
  page: number,
  size?: number
): SymbolMatrixPage
