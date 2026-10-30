// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export interface TreeNode extends EntityRecord {
  children: TreeNode[]
}

export interface TreeMoveInput {
  sourceId: EntityId
  targetId: EntityId
  dropType: 'before' | 'after' | 'inner'
}

export interface TreeParentInput {
  nodeId: EntityId
  parentId?: EntityId | null
}
export const getIotProductCategoryPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/product-category/page', params })

export const getIotProductCategory = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/product-category/get?id=' + id })

export const getIotProductCategorySimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/product-category/simple-list', params })

export const listIotProductCategoryByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/product-category/list-by-condition', data })

export const createIotProductCategory = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/product-category/create', data })

export const upsertIotProductCategory = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/product-category/upsert', data })

export const updateIotProductCategory = (data: EntityInput) => request.put<number>({ url: '/iot/product-category/update', data })

export const deleteIotProductCategory = (id: EntityId) => request.delete<boolean>({ url: '/iot/product-category/delete?id=' + id })

export const deleteIotProductCategoryList = (ids: EntityId[]) => request.delete<boolean>({ url: '/iot/product-category/delete-list', params: { ids: ids.join(',') } })

export const getIotProductCategoryTree = (params?: { keyword?: string }) => request.get<TreeNode[]>({ url: '/iot/product-category/tree', params })

export const moveIotProductCategory = (data: TreeMoveInput) => request.put<boolean>({ url: '/iot/product-category/move', data })

export const changeParentIotProductCategory = (data: TreeParentInput) => request.put<boolean>({ url: '/iot/product-category/change-parent', data })
