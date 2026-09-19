import request from '@/config/axios'
import type { EntityId, PageResult } from '@/api/iot/rule/scene'

export interface AlertReceiver {
  id: EntityId
  username?: string
  nickname?: string
  realname?: string
}

export interface AlertConfig {
  id?: EntityId
  createTime?: string
  updateTime?: string
  name: string
  description?: string
  level: number
  status: number
  receiveTypes: number[]
  smsTemplateCode?: string
  mailTemplateCode?: string
  notifyTemplateCode?: string
  sceneRules: Array<{ id: EntityId; name?: string }>
  sceneRuleIds?: EntityId[]
  receiveUsers: AlertReceiver[]
  receiveUserIds?: EntityId[]
}

export interface AlertConfigPageQuery {
  pageNo: number
  pageSize: number
  name?: string
  status?: number
  createTime?: string[]
}

const normalizeConfig = (config: AlertConfig): AlertConfig => ({
  ...config,
  receiveTypes: config.receiveTypes ?? [],
  sceneRules: config.sceneRules ?? [],
  sceneRuleIds:
    config.sceneRuleIds ?? config.sceneRules?.map((rule) => rule.id!).filter(Boolean) ?? [],
  receiveUsers: config.receiveUsers ?? [],
  receiveUserIds:
    config.receiveUserIds ?? config.receiveUsers?.map((user) => user.id).filter(Boolean) ?? []
})

export const AlertConfigApi = {
  async getPage(params: AlertConfigPageQuery): Promise<PageResult<AlertConfig>> {
    const page = await request.get<{
      list?: AlertConfig[]
      total?: number | string
    }>({ url: '/iot/alert-config/page', params })
    return {
      list: (page.list ?? []).map(normalizeConfig),
      total: Number(page.total ?? 0)
    }
  },

  async get(id: EntityId): Promise<AlertConfig> {
    return normalizeConfig(
      await request.get<AlertConfig>({ url: '/iot/alert-config/get', params: { id } })
    )
  },

  async simpleList(): Promise<AlertConfig[]> {
    const list = await request.get<AlertConfig[]>({ url: '/iot/alert-config/simple-list' })
    return list.map(normalizeConfig)
  },

  create(data: AlertConfig): Promise<EntityId> {
    return request.post({ url: '/iot/alert-config/create', data })
  },

  update(data: AlertConfig): Promise<number> {
    return request.put({ url: '/iot/alert-config/update', data })
  },

  delete(id: EntityId): Promise<number> {
    return request.delete({ url: '/iot/alert-config/delete', params: { id } })
  },

  deleteList(ids: EntityId[]): Promise<number> {
    return request.delete({ url: '/iot/alert-config/delete-list', params: { ids: ids.join(',') } })
  }
}
