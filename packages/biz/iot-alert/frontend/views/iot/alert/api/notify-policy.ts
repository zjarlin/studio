import request from '@ui-kit/http'
import type { EntityId } from '@ui-kit/types'

/** 通知策略：收件人、渠道、模板、重复间隔、静默的唯一事实来源。 */
export interface NotifyPolicy {
  id?: EntityId
  tenantId?: EntityId | null
  name: string
  status: number
  matchConditions: Record<string, unknown>
  effectiveWindow?: Record<string, unknown> | null
  repeatIntervalSeconds?: number | null
  escalationPolicyId?: EntityId | null
  channels: NotifyPolicyChannel[]
}

export interface NotifyPolicyChannel {
  id?: EntityId
  level: number
  channel: number
  templateCode?: string | null
}

export interface SilenceInput {
  matcher: Record<string, unknown>
  startsAt: string
  endsAt: string
  reason: string
}

export interface SilenceView {
  id: EntityId
  matcher: Record<string, unknown>
  startsAt: string
  endsAt: string
  reason: string
  status: number
}

export interface ResolveResult {
  plans: Array<{
    eventId: string
    policyId: EntityId
    level: number
    channel: number
    recipient: string
    message: string
    repeatIntervalSeconds?: number | null
  }>
  suppressed: boolean
  reason?: string | null
}

export const NotifyPolicyApi = {
  list(): Promise<NotifyPolicy[]> {
    return request.get({ url: '/iot/notify-policy/list' })
  },
  save(data: NotifyPolicy): Promise<EntityId> {
    return request.post({ url: '/iot/notify-policy/save', data })
  },
  delete(id: EntityId): Promise<boolean> {
    return request.delete({ url: '/iot/notify-policy/delete', params: { id } })
  },
  resolve(input: {
    eventId: string
    tenantId?: EntityId | null
    level: number
    labels?: Record<string, string>
    variables?: Record<string, unknown>
  }): Promise<ResolveResult> {
    return request.post({ url: '/iot/notify-policy/resolve', data: input })
  },
  silences(): Promise<SilenceView[]> {
    return request.get({ url: '/iot/notify-policy/silences' })
  },
  /** 规则编码候选：取自规则引擎规则定义（/iot/rule-engine 为空表，真正的定义在 general）。pageSize 上限为 100。 */
  async ruleOptions(): Promise<Array<{ ruleCode: string; name: string }>> {
    const page = await request.get<{ list: Array<{ ruleCode: string; name: string }> }>({
      url: '/iot/general-rule-engine/page',
      params: { pageNo: 1, pageSize: 100 }
    })
    return (page?.list ?? []).filter((item) => Boolean(item?.ruleCode))
  },
  /**
   * 通知模板候选。后端 templateContent 按编码前缀路由到不同模板表：
   * sms: → system_sms_template / mail: → system_mail_template / notify: → system_notify_template（无前缀也走站内信）。
   * 因此下拉返回不带前缀的原始 code，由页面按渠道补前缀作为提交值。pageSize 上限为 100。
   */
  async templateOptions(channel: number): Promise<Array<{ code: string; name: string; status: number }>> {
    const url = channel === 1 ? '/system/sms-template/page'
      : channel === 2 ? '/system/mail-template/page'
        : '/system/notify-template/page'
    const page = await request.get<{ list: Array<{ code: string; name: string; status: number }> }>({
      url,
      params: { pageNo: 1, pageSize: 100 }
    })
    return (page?.list ?? []).filter((item) => Boolean(item?.code))
  },
  createSilence(data: SilenceInput): Promise<EntityId> {
    return request.post({ url: '/iot/notify-policy/silence', data })
  },
  updateSilence(id: EntityId, data: SilenceInput): Promise<boolean> {
    return request.put({ url: '/iot/notify-policy/silence', params: { id }, data })
  },
  revokeSilence(id: EntityId): Promise<boolean> {
    return request.delete({ url: '/iot/notify-policy/silence', params: { id } })
  }
}

/** 渠道字典值（与 iot_alert_receive_type 对齐）。 */
export const NOTIFY_CHANNELS = [
  { value: 1, label: '短信' },
  { value: 2, label: '邮件' },
  { value: 3, label: '站内信' },
  { value: 4, label: 'WebSocket 弹窗' }
]

/** 模板编码前缀：与后端 NotifyContactResolver.templateContent 的前缀路由一致。 */
export const TEMPLATE_PREFIX: Record<number, string> = {
  1: 'sms', // 短信 → system_sms_template
  2: 'mail', // 邮件 → system_mail_template
  3: 'notify' // 站内信 → system_notify_template
}

/** 告警级别（与 iot_alert_level 对齐）。 */
export const ALERT_LEVELS = [
  { value: 1, label: '提示 INFO' },
  { value: 3, label: '警告 WARN' },
  { value: 5, label: '错误 ERROR' }
]
