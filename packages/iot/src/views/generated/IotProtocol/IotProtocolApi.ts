// 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。
import request from '@/config/axios'

export type EntityId = string | number
export type EntityInput = Record<string, any>
export type EntityRecord = EntityInput & { id: EntityId }

export interface PageResult<T> {
  list: T[]
  total: number
}

export const getIotProtocolPage = (params: Record<string, unknown>) => request.get<PageResult<EntityRecord>>({ url: '/iot/protocol/page', params })

export const getIotProtocol = (id: EntityId) => request.get<EntityRecord>({ url: '/iot/protocol/get?id=' + id })

export const getIotProtocolSimpleList = (params?: Record<string, unknown>) => request.get<EntityRecord[]>({ url: '/iot/protocol/simple-list', params })

export const listIotProtocolByCondition = (data?: EntityInput) => request.post<EntityRecord[]>({ url: '/iot/protocol/list-by-condition', data })
