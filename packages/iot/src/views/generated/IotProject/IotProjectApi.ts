// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotProjectPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/project/page', params })

export const getIotProject = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/project/get?id=' + id })

export const getIotProjectSimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/project/simple-list', params })

export const listIotProjectByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/project/list-by-condition', data })

export const createIotProject = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/project/create', data })

export const upsertIotProject = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/project/upsert', data })

export const updateIotProject = (data: EntityInput) => request.put<number>({ url: '/iot/project/update', data })

export const deleteIotProject = (id: EntityId) => request.delete<boolean>({ url: '/iot/project/delete?id=' + id })

export const deleteIotProjectList = (ids: EntityId[]) => request.delete<boolean>({ url: '/iot/project/delete-list', params: { ids: ids.join(',') } })
