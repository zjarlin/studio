import type { Pagination, Recordable, TableColumn } from '@zjarlin/ui-foundation/types/schema'

export type TableProps = {
  pageSize?: number
  currentPage?: number
  // 是否多选
  selection?: boolean
  // 是否所有的超出隐藏，优先级低于schema中的showOverflowTooltip,
  showOverflowTooltip?: boolean
  // 表头
  columns?: TableColumn[]
  // 是否展示分页
  pagination?: Pagination | undefined
  // 仅对 type=selection 的列有效，类型为 Boolean，为 true 则会在数据更新之后保留之前选中的数据（需指定 row-key）
  reserveSelection?: boolean
  // 加载状态
  loading?: boolean
  // 是否叠加索引
  reserveIndex?: boolean
  // 对齐方式
  align?: 'left' | 'center' | 'right'
  // 表头对齐方式
  headerAlign?: 'left' | 'center' | 'right'
  data?: Recordable
  expand?: boolean
} & Recordable

/**
 * 分页列表的最小形状（`TableSelectForm.open()` 的取数函数返回值）。
 *
 * 不引 `@zjarlin/ui-foundation` 的 `PageResult`：这个组件在 `@zjarlin/ui-kit` 最底层，
 * 只用到两个字段；形状写在这里，调用方传 `PageResult<T>` 也能结构化兼容。
 * `total` 允许字符串是后端 `Long` 序列化的实情。
 */
export interface TableSelectPage {
  list?: unknown[]
  total?: number | string
}

/** `TableSelectForm.open()` 接受的取数函数。 */
export type TableSelectLoader = (params: {
  pageNo: number
  pageSize: number
}) => Promise<TableSelectPage>
