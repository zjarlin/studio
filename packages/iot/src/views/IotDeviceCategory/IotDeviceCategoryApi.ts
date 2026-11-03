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
export const getIotDeviceCategoryPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/device-category/page', params })

export const getIotDeviceCategory = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/device-category/get?id=' + id })

export const getIotDeviceCategorySimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/device-category/simple-list', params })

export const listIotDeviceCategoryByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/device-category/list-by-condition', data })

export const createIotDeviceCategory = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/device-category/create', data })

export const upsertIotDeviceCategory = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/device-category/upsert', data })

export const updateIotDeviceCategory = (data: EntityInput) => request.put<number>({ url: '/iot/device-category/update', data })

export const deleteIotDeviceCategory = (id: EntityId) => request.delete<boolean>({ url: '/iot/device-category/delete?id=' + id })

export const deleteIotDeviceCategoryList = (ids: EntityId[]) => request.delete<boolean>({ url: '/iot/device-category/delete-list', params: { ids: ids.join(',') } })

export const getIotDeviceCategoryTree = (params?: { keyword?: string }) => request.get<TreeNode[]>({ url: '/iot/device-category/tree', params })

export const moveIotDeviceCategory = (data: TreeMoveInput) => request.put<boolean>({ url: '/iot/device-category/move', data })

export const changeParentIotDeviceCategory = (data: TreeParentInput) => request.put<boolean>({ url: '/iot/device-category/change-parent', data })
