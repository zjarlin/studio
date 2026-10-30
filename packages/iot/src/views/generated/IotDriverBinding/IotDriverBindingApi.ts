// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotDriverBindingPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/driver-binding/page', params })

export const getIotDriverBinding = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/driver-binding/get?id=' + id })

export const getIotDriverBindingSimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/driver-binding/simple-list', params })

export const listIotDriverBindingByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/driver-binding/list-by-condition', data })
