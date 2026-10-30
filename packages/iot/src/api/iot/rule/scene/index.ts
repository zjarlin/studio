import request from '@/config/axios'

export type EntityId = string

export interface SceneRuleCondition {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  operator: string
  param: string
}

export interface SceneRuleTrigger {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  operator?: string
  value?: string
  cronExpression?: string
  conditionGroups?: SceneRuleCondition[][]
}

export interface SceneRuleAction {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  params?: string
  alertConfigId?: EntityId
}

export interface SceneRule {
  id?: EntityId
  createTime?: string
  updateTime?: string
  name: string
  description?: string
  lastTriggerTime?: string
  status: number
  triggers: SceneRuleTrigger[]
  actions: SceneRuleAction[]
}

export interface SceneRulePageQuery {
  pageNo: number
  pageSize: number
  name?: string
  status?: number
  createTime?: string[]
}

export interface PageResult<T> {
  list: T[]
  total: number
}

const normalizePage = <T>(page: { list?: T[]; total?: number | string }): PageResult<T> => ({
  list: page.list ?? [],
  total: Number(page.total ?? 0)
})

export const SceneRuleApi = {
  async getPage(params: SceneRulePageQuery): Promise<PageResult<SceneRule>> {
    const page = await request.get<{ list?: SceneRule[]; total?: number | string }>({
      url: '/iot/scene-rule/page',
      params
    })
    return normalizePage(page)
  },

  get(id: EntityId): Promise<SceneRule> {
    return request.get({ url: '/iot/scene-rule/get', params: { id } })
  },

  simpleList(): Promise<SceneRule[]> {
    return request.get({ url: '/iot/scene-rule/simple-list' })
  },

  create(data: SceneRule): Promise<EntityId> {
    return request.post({ url: '/iot/scene-rule/create', data })
  },

  update(data: SceneRule): Promise<number> {
    return request.put({ url: '/iot/scene-rule/update', data })
  },

  delete(id: EntityId): Promise<number> {
    return request.delete({ url: '/iot/scene-rule/delete', params: { id } })
  },

  deleteList(ids: EntityId[]): Promise<number> {
    return request.delete({ url: '/iot/scene-rule/delete-list', params: { ids: ids.join(',') } })
  }
}
