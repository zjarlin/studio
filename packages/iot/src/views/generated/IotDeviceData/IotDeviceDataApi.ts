// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotDeviceDataPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/device-data/page', params })

export const getIotDeviceData = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/device-data/get?id=' + id })

export const listIotDeviceDataByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/device-data/list-by-condition', data })
