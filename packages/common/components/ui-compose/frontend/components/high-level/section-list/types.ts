/**
 * 一节内容：`items` 是这一节要渲染的条目，`groups` 是可选的第二层。
 *
 * 形状与 `@scada-kernel/graphics/symbol-taxonomy.mjs` 的 `SymbolGroupEntry` 相容，
 * 分组的产出方不必再复制一份结构；`key` 只用于折叠状态与定位，缺省时按索引兜底。
 */
export interface SectionListSection<T> {
  key?: string
  label: string
  count?: number
  items: readonly T[]
  groups?: readonly SectionListSection<T>[]
}

/** 归一化后的可渲染小节：键必有，子分组已是同一形状。 */
export interface RenderedSection<T> extends SectionListSection<T> {
  key: string
  groups: RenderedSection<T>[]
}
