/**
 * 通知策略解析：`NotifyPolicyService` / `NotifyContactResolver` 的 TS 对应。
 *
 * JVM 基线（javap 抽取，见台账）：
 * - `NotifyPolicyService.resolve(NotifyEvent)`：enabledPolicies → matches → inEffectiveWindow
 *   → activeSilence → inhibited → groupIds → groupMembers → contacts → DeliveryPlan
 * - `matches(matchConditions, event)` 的键：`level` / `ruleCodes` / `match` / `startHour` / `endHour`
 * - `render(template, variables)`：`${...}`（渠道正文模板）与 `{{...}}`（站内信外壳模板）
 *   两套占位符都按同一份 variables 替换，未提供的 key 原样保留
 * - `NotifyContactResolver.templateContent(code)`：按 `sms:` / `mail:` / `notify:` 前缀路由模板表
 *
 * 本批只做 resolve planning，写投递回执（`insertDelivery`）与真正发送属后置批次。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type {
  NotifyGroupMember,
  NotifyPolicy,
  ResolveResult,
} from '../../shared/index.ts'
import { TEMPLATE_PREFIX } from '../../shared/index.ts'
import { alertSql, type AlertSql } from '../sql.ts'
import { NotifyRepository } from './notify-repository.ts'

type NotifyResolveDb = Pick<Db, 'connection' | 'query'>

/** 与 shared `NotifyPolicyService.resolve` 入参同形。 */
export interface NotifyEvent {
  readonly eventId: string
  readonly tenantId?: string | null
  readonly level: number
  readonly labels?: Readonly<Record<string, string>>
  readonly variables?: Readonly<Record<string, unknown>>
}

@Single()
export class NotifyResolveService {
  private readonly dialect: AlertSql

  constructor(
    @inject(NotifyRepository) private readonly store: NotifyRepository,
    @inject(GRM_DB) private readonly db: NotifyResolveDb,
  ) {
    this.dialect = alertSql(db)
  }

  async resolve(event: NotifyEvent): Promise<ResolveResult> {
    const policies = (await this.store.enabledPolicies()).filter((policy) =>
      policy.tenantId === null || policy.tenantId === undefined
      || (event.tenantId !== undefined && policy.tenantId === event.tenantId),
    )
    if (policies.length === 0) return { plans: [], suppressed: false, reason: null }

    const silences = await this.store.listSilences()
    const now = Date.now()
    const active = silences.find((silence) =>
      silence.status === 1
      && Date.parse(silence.startsAt) <= now
      && Date.parse(silence.endsAt) >= now
      && this.matches(silence.matcher, event),
    )
    if (active !== undefined) {
      return { plans: [], suppressed: true, reason: active.reason }
    }

    const inhibits = await this.store.listInhibits()
    const activeAlarms = await this.store.activeAlarmLabels(event.tenantId ?? null)
    const inhibited = inhibits.some((rule) =>
      this.matches(rule.source, event)
      && activeAlarms.some((alarm) =>
        this.matches(rule.target, { ...event, labels: alarmLabelsOf(alarm), level: Number(alarm.alarmLevel ?? event.level) })
        && rule.equalLabels.every((key) =>
          String(event.labels?.[String(key)] ?? '') === String(alarmLabelsOf(alarm)[String(key)] ?? '')),
      ),
    )
    if (inhibited) {
      return { plans: [], suppressed: true, reason: '被抑制规则命中' }
    }

    const plans: ResolveResult['plans'] = []
    for (const policy of policies) {
      if (!this.matches(policy.matchConditions, event)) continue
      if (!this.inEffectiveWindow(policy.effectiveWindow, event)) continue
      const groupIds = jsonIds(policy.matchConditions.groupIds)
      if (groupIds.length === 0) continue
      const members = await this.store.membersOfGroups(groupIds)
      if (members.length === 0) continue

      for (const channel of policy.channels) {
        // `iot_notify_policy_channel.level` 是「该等级走这个渠道」，按事件等级
        // 相等匹配（设计文档 iot-alert-notify-redesign-backlog N2 验收：一次事件
        // 按级别命中不同渠道组合）。先前只校验策略级 matchConditions.level，
        // 渠道等级从不参与过滤，于是给「警告 WARN → 站内信」配的策略在
        // 提示 INFO 告警上也会把站内信计划发出去。
        if (Number(channel.level) !== Number(event.level)) continue
        for (const member of members) {
          // ROLE 成员必须展开成具体用户：旧实现把角色 id 当 memberId 传给
          // resolveContact，于是 channel=1/2 去 `system_role` 查不存在的 mobile/email
          // 直接 SQL 报错，channel=3/4 则把「角色 id」当成用户 id 写站内信。
          // 覆盖值按渠道分列：ROLE 成员只有「当前渠道」有覆盖时才直投（覆盖值不属于任何
          // 具体用户），否则展开成 USER 成员，让每个用户用自己的资料或自己的覆盖值。
          const hasOverride = this.overrideOf(member, channel.channel) !== null
          const targets = member.memberType === 'ROLE' && !hasOverride
            ? await this.roleMembers(String(member.memberId))
            : [member]
          for (const target of targets) {
          const recipient = await this.resolveContact(target, channel.channel, event.tenantId ?? null)
          if (recipient === null || recipient === '') continue
          const template = await this.templateContent(channel.templateCode, channel.channel)
          // 内置站内信外壳模板 alarm_notify 的正文是 {{content}}，只能由 sendInApp 最外层替换。
          // 若策略误把它选成正文模板，这里必须先把 {{content}} 解析成规则渲染出的告警正文，
          // 否则 iot_notify_delivery.message 与 system_user_message.content 都会落字面量 {{content}}。
          const fallbackText = `告警事件：${event.eventId}，级别 ${event.level}`
          const alarmContent = event.variables?.alarmContent ?? fallbackText
          const variables = {
            ...(event.variables ?? {}),
            eventId: event.eventId,
            level: String(event.level),
            ...event.labels,
            alarmContent,
            content: alarmContent,
          }
          const message = render(template, variables)
          plans.push({
            eventId: event.eventId,
            policyId: policy.id === undefined ? '' : String(policy.id),
            level: channel.level,
            channel: channel.channel,
            recipient,
            message,
            templateCode: channel.templateCode ?? null,
            // 阿里云 TemplateParam 只认正文里声明的变量；渲染后的 message 不能替代它。
            templateParams: templateParamsOf(template, variables),
            repeatIntervalSeconds: policy.repeatIntervalSeconds ?? null,
          })
          }
        }
      }
    }
    return { plans, suppressed: false, reason: null }
  }

  /** JVM `NotifyPolicyService.matches` 的键口径。 */
  private matches(conditions: Record<string, unknown>, event: NotifyEvent): boolean {
    const level = conditions.level
    if (level !== undefined && level !== null) {
      const accepted = Array.isArray(level) ? level : [level]
      if (!accepted.some((value) => Number(value) === event.level)) return false
    }
    const ruleCodes = conditions.ruleCodes
    if (ruleCodes !== undefined && ruleCodes !== null) {
      const accepted = Array.isArray(ruleCodes) ? ruleCodes.map(String) : [String(ruleCodes)]
      const code = event.labels?.ruleCode ?? event.variables?.ruleCode
      if (code === undefined || !accepted.includes(String(code))) return false
    }
    const match = conditions.match
    if (match !== undefined && match !== null && typeof match === 'object' && !Array.isArray(match)) {
      for (const [key, expected] of Object.entries(match as Record<string, unknown>)) {
        if (String(event.labels?.[key] ?? '') !== String(expected)) return false
      }
    }
    return true
  }

  /** JVM `inEffectiveWindow`：startHour/endHour 是 0..23 的整数，跨零点表示夜间窗口。 */
  private inEffectiveWindow(window: Record<string, unknown> | null | undefined, event: NotifyEvent): boolean {
    if (window === null || window === undefined) return true
    const start = window.startHour
    const end = window.endHour
    if (start === undefined || end === undefined) return true
    const from = Number(start)
    const to = Number(end)
    if (!Number.isFinite(from) || !Number.isFinite(to)) return true
    const hour = new Date().getHours()
    return from <= to ? hour >= from && hour < to : hour >= from || hour < to
  }

  /** 当前渠道的覆盖值；空串按未配置处理。 */
  private overrideOf(member: NotifyGroupMember, channel: number): string | null {
    if (channel !== 1 && channel !== 2) return null
    const value = channel === 1 ? member.mobileOverride : member.emailOverride
    if (value === null || value === undefined) return null
    const text = String(value).trim()
    return text === '' ? null : text
  }

  /** JVM `NotifyContactResolver.resolve(member, channel, tenantId)`。 */
  /**
   * 联系方式覆盖只对短信（1）/ 邮件（2）生效，且按渠道分列：
   * 短信取 `mobileOverride`，邮件取 `emailOverride`。两列都留空时回退到用户资料。
   *
   * 站内信（3）/ WebSocket（4）不读覆盖值，必须按 USER 成员的 `memberId` 直投：发送器用
   * `Number(plan.recipient)` 校验并定向，把 `994269153@qq.com` 传过去只会得到 NaN，
   * 于是两条渠道都落「收件人不是有效用户编号」而投递失败（截图里的现象）。
   * ROLE 成员即使带了覆盖也没有确定的用户编号，这两种渠道跳过。
   */
  private async resolveContact(member: NotifyGroupMember, channel: number, tenantId: string | null): Promise<string | null> {
    if (channel === 3 || channel === 4) {
      return member.memberType === 'USER' && member.memberId !== '' && member.memberId !== null
        ? String(member.memberId)
        : null
    }
    const override = this.overrideOf(member, channel)
    if (override !== null) return override
    const d = this.dialect
    const b = d.bindings()
    const table = member.memberType === 'ROLE' ? 'system_role' : 'system_users'
    const column = channel === 1 ? 'mobile' : 'email'
    const where = d.idEquals('id', String(member.memberId), b)
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT ${column} AS contact FROM ${table} WHERE ${where} LIMIT 1`,
      b.bindings,
    )
    const value = rows[0]?.contact
    return value === null || value === undefined ? null : String(value)
  }

  /** ROLE 成员展开成 USER 成员；`system_user_role` 是芋道的角色-用户关联表。 */
  private async roleMembers(roleId: string): Promise<NotifyGroupMember[]> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Record<string, unknown>>(
      d.sql(`SELECT ${d.idColumn('user_id', 'user_id')} FROM system_user_role `
        + `WHERE ${d.idEquals('role_id', roleId, b)} ORDER BY user_id`),
      b.bindings,
    )
    return rows.map((row) => ({
      id: String(row.user_id),
      groupId: '',
      memberType: 'USER' as const,
      memberId: String(row.user_id),
      channel: null,
      mobileOverride: null,
      emailOverride: null,
    }))
  }

  /** JVM `NotifyContactResolver.templateContent(code)`：按前缀路由三张模板表。 */
  private async templateContent(code: string | null | undefined, channel: number): Promise<string> {
    // 站内信（3）/ WebSocket（4）没配正文模板时直接用规则告警内容；短信/邮件保持原兜底文案。
    // WebSocket 必须走这一支：它的帧正文就是投递回执里的 message，用旧的「告警事件：id，级别 n」
    // 兜底会丢掉规则算出的 alarmContent，和实时告警弹窗/告警记录里的正文对不上。
    // 注意 alarm_notify 是系统内置的「外壳模板」（content={{content}}），不是正文模板，
    // 这里即使被误选也会经下面的 render 解析成 alarmContent，不会落字面量。
    const fallback = channel === 3 || channel === 4
      ? '${alarmContent}'
      : '告警事件：${eventId}，级别 ${level}'
    if (code === null || code === undefined || code === '') return fallback
    const d = this.dialect
    let table = 'system_notify_template'
    let rawCode = code
    if (code.startsWith('sms:') || code.startsWith('mail:') || code.startsWith('notify:')) {
      const prefix = code.slice(0, code.indexOf(':'))
      rawCode = code.slice(prefix.length + 1)
      table = prefix === TEMPLATE_PREFIX[1] ? 'system_sms_template'
        : prefix === TEMPLATE_PREFIX[2] ? 'system_mail_template'
          : prefix === TEMPLATE_PREFIX[3] ? 'system_notify_template'
            : 'system_notify_template'
    } else if (channel === 1) {
      table = 'system_sms_template'
    } else if (channel === 2) {
      // 无前缀的邮件编码此前会落进默认的 system_notify_template，导致策略选了
      // 邮件模板却渲染出站内信正文（或取不到模板回退到兜底文案）。
      table = 'system_mail_template'
    }
    const b = d.bindings()
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT content FROM ${table} WHERE code = ${b.add(rawCode)} LIMIT 1`,
      b.bindings,
    )
    return rows[0]?.content === null || rows[0]?.content === undefined ? fallback : String(rows[0].content)
  }
}

/**
 * 渠道正文模板渲染。三套占位符共用同一份 variables：
 * - `${ident}` / `${a.b}`：策略正文模板语法（JVM `render` 原口径）；
 * - `{{ident}}`：站内信外壳模板 `alarm_notify` 的语法，误选为正文模板时也能解析；
 * - `{ident}`：测试弹窗与运营商短信模板里常见的写法。
 *
 * 单花括号这一支不能省：前端 `template-test.mjs` 的 `templateParamsOf()` 与这里的
 * `templateParamsOf()` 都认三种语法并会为 `{deviceName}` 生成输入框/网关参数，
 * 若正文渲染只认前两种，用户填了值也替换不掉（邮件正文里残留 `{deviceName}`）。
 * 顺序保证 `{{x}}` 先被第二支整段吃掉，不会被拆成两个 `{x}`。
 * 未提供的 key 原样保留，与 JVM `render` 的容错口径一致。
 */
export function render(template: string, variables: Readonly<Record<string, unknown>>): string {
  return template.replace(/\$\{([A-Za-z0-9_.]+)\}|\{\{([A-Za-z0-9_.]+)\}\}|\{([A-Za-z0-9_.]+)\}/g,
    (whole: string, dollarKey: string | undefined, braceKey: string | undefined, singleKey: string | undefined) => {
      const key = dollarKey ?? braceKey ?? singleKey
      if (key === undefined) return whole
      const value = variables[key]
      return value === undefined || value === null ? whole : String(value)
    })
}

/**
 * 短信渠道送服务商的 TemplateParam：只取正文里实际出现的占位符，值一律字符串化
 * （阿里云要求 TemplateParam 的值是字符串，多余键反而可能被判模板非法）。
 * 这里比 `render()` 多认单花括号 —— 运营商模板普遍用 `${x}`，老模板也有 `{x}`。
 */
export function templateParamsOf(
  template: string,
  variables: Readonly<Record<string, unknown>>,
): Record<string, string> {
  const params: Record<string, string> = {}
  const pattern = /\$\{([A-Za-z0-9_.]+)\}|\{\{([A-Za-z0-9_.]+)\}\}|\{([A-Za-z0-9_.]+)\}/g
  for (const match of template.matchAll(pattern)) {
    const key = match[1] ?? match[2] ?? match[3]
    if (key === undefined || Object.prototype.hasOwnProperty.call(params, key)) continue
    const value = variables[key]
    params[key] = value === undefined || value === null ? '' : String(value)
  }
  return params
}

function jsonIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter((id) => /^\d+$/.test(id))
  if (typeof value !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.map(String).filter((id) => /^\d+$/.test(id))
      : []
  } catch {
    return []
  }
}

function alarmLabelsOf(row: Record<string, unknown>): Record<string, string> {
  const dedupKey = row.dedupKey
  if (dedupKey === null || dedupKey === undefined) return {}
  const parsed = typeof dedupKey === 'string' ? JSON.parse(dedupKey) as unknown : dedupKey
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
  )
}
