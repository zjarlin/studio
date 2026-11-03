// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotDevicePage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/device/page', params })

export const getIotDevice = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/device/get?id=' + id })

export const getIotDeviceSimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/device/simple-list', params })

export const listIotDeviceByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/device/list-by-condition', data })

export const createIotDevice = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/device/create', data })

export const upsertIotDevice = (data: EntityInput) => request.post<EntityRecord>({ url: '/iot/device/upsert', data })

export const updateIotDevice = (data: EntityInput) => request.put<number>({ url: '/iot/device/update', data })

export const deleteIotDevice = (id: EntityId) => request.delete<boolean>({ url: '/iot/device/delete?id=' + id })

export const deleteIotDeviceList = (ids: EntityId[]) => request.delete<boolean>({ url: '/iot/device/delete-list', params: { ids: ids.join(',') } })
