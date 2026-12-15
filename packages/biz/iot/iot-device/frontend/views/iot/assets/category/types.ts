import type { EntityId } from './category-source'

/** 表单模型 = 契约里可写的列（名称 / 命名空间 / 排序值）。 */
export interface CategoryFormModel {
  id?: EntityId
  name: string
  namespace?: string
  sort?: number
}
