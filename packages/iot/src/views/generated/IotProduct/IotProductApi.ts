// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotProductPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/product/page', params })

export const getIotProduct = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/product/get?id=' + id })

export const getIotProductSimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/product/simple-list', params })

export const listIotProductByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/product/list-by-condition', data })

export const createIotProduct = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/product/create', data })

export const upsertIotProduct = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/product/upsert', data })

export const updateIotProduct = (data: EntityInput) => request.put<number>({ url: '/iot/product/update', data })

export const deleteIotProduct = (id: EntityId) => request.delete<boolean>({ url: '/iot/product/delete?id=' + id })

export const deleteIotProductList = (ids: EntityId[]) => request.delete<boolean>({ url: '/iot/product/delete-list', params: { ids: ids.join(',') } })
