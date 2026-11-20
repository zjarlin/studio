import request from '@ui-kit/http'
import type { EntityId, PageResult } from '@ui-kit/types'

/** 推送人（告警接收人），不要求是系统用户。 */
export interface PushRecipientRef {
  id: EntityId
  name?: string
  email?: string
  mobile?: string
  status?: number
}

/**
 * 告警配置（历史兼容）。
 *
 * 收件人、渠道、模板已迁移到通知策略（见 notify-policy.ts）；本 API 仅为存量数据与
 * 尚未迁移的调用方保留读写能力，新功能不要再用它配置通知。菜单入口已在 N9 停用。
 */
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
  /** 兼容旧响应：旧版通过关联对象回传，现已改为规则编号列。 */
  sceneRules?: Array<{ id: EntityId; name?: string }>
  sceneRuleIds: EntityId[]
  pushRecipients: PushRecipientRef[]
  pushRecipientIds?: EntityId[]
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
  sceneRuleIds: [
    ...new Set(
      (config.sceneRuleIds ?? config.sceneRules?.map((rule) => rule.id!).filter(Boolean) ?? []).map(
        (id) => String(id)
      )
    )
  ],
  pushRecipients: config.pushRecipients ?? [],
  pushRecipientIds:
    config.pushRecipientIds ??
    config.pushRecipients?.map((r) => r.id).filter(Boolean) ??
    []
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
