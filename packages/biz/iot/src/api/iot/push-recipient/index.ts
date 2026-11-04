import request from '@/config/axios'
import type { EntityId, PageResult } from '@iot/api/iot/rule/scene'

/** 推送人（告警接收人），不要求是系统用户，有手机号或邮箱即可。 */
export interface PushRecipient {
  id?: EntityId
  name: string
  email?: string
  mobile?: string
  status?: number
  createTime?: string
  updateTime?: string
}

export interface PushRecipientPageQuery {
  pageNo: number
  pageSize: number
  name?: string
  email?: string
  mobile?: string
  status?: number
  createTime?: string[]
}

const normalizePage = (page: { list?: PushRecipient[]; total?: number | string }): PageResult<PushRecipient> => ({
  list: page.list ?? [],
  total: Number(page.total ?? 0)
})

export const PushRecipientApi = {
  getPage(params: PushRecipientPageQuery): Promise<PageResult<PushRecipient>> {
    return request
      .get<{ list?: PushRecipient[]; total?: number | string }>({ url: '/iot/push-recipient/page', params })
      .then(normalizePage)
  },

  get(id: EntityId): Promise<PushRecipient> {
    return request.get<PushRecipient>({ url: '/iot/push-recipient/get', params: { id } })
  },

  simpleList(params?: Record<string, unknown>): Promise<PushRecipient[]> {
    return request.get<PushRecipient[]>({ url: '/iot/push-recipient/simple-list', params })
  },

  create(data: PushRecipient): Promise<EntityId> {
    return request.post({ url: '/iot/push-recipient/create', data })
  },

  update(data: PushRecipient): Promise<number> {
    return request.put({ url: '/iot/push-recipient/update', data })
  },

  delete(id: EntityId): Promise<number> {
    return request.delete({ url: '/iot/push-recipient/delete', params: { id } })
  },

  deleteList(ids: EntityId[]): Promise<number> {
    return request.delete({ url: '/iot/push-recipient/delete-list', params: { ids: ids.join(',') } })
  }
}
