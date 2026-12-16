/**
 * 通知策略解析：`NotifyPolicyService` / `NotifyContactResolver` 的 TS 对应。
 *
 * JVM 基线（javap 抽取，见台账）：
 * - `NotifyPolicyService.resolve(NotifyEvent)`：enabledPolicies → matches → inEffectiveWindow
 *   → activeSilence → inhibited → groupIds → groupMembers → contacts → DeliveryPlan
 * - `matches(matchConditions, event)` 的键：`level` / `ruleCodes` / `match` / `startHour` / `endHour`
 * - `render(template, variables)`：`${...}`（渠道正文模板）与 `{{...}}`（站内信外壳模板）
 *   两套占位符都按同一份 variables 替换，未提供的 key 明确失败
 * - `NotifyContactResolver.templateContent(code)`：按 `sms:` / `mail:` / `notify:` 前缀路由模板表
 *
 * 本批只做 resolve planning，写投递回执（`insertDelivery`）与真正发送属后置批次。
 *
 * ## 两层模板的权威源（A 方案）
 *
 * 规则动作的「消息模板」先渲染成告警正文（`alarmContent`，同时写 `iot_fault_alarm`），
 * 再由本文件的渠道模板渲染成最终投递正文（`plan.message`）。渠道模板只做「信封」：
 * 新模板正文应写 `${alarmContent}`，设备名/规则名等身份信息由规则消息模板那层给出。
 * 四渠道未配模板时统一回退到 `${alarmContent}`，不再有丢掉规则消息的兜底分支。
 * `deviceName` / `rootObjectName` 等别名仅为兼容存量模板保留，不是权威写法。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import {
  exactIntegerTextAt,
  jsonTokenText,
  parseJsonPreservingNumbers,
} from '@zjarlin/platform-wire/backend'
import type {
  NotifyGroupMember,
  NotifyPolicy,
  ResolveResult,
} from '../../shared/index.ts'
import { alertSql, type AlertSql } from '../sql.ts'
import { NotifyRepository } from './notify-repository.ts'
import { templateRefOf } from './notify-template-ref.ts'

type NotifyResolveDb = Pick<Db, 'connection' | 'query' | 'client'>

/** 与 shared `NotifyPolicyService.resolve` 入参同形。 */
export interface NotifyEvent {
  readonly eventId: string
  readonly tenantId?: string | null
  readonly level: number
  readonly labels?: Readonly<Record<string, string>>
  readonly variables?: Readonly<Record<string, unknown>>
  /** 事件发生时刻（ISO 文本或毫秒）；缺省取当前时刻，与 JVM `Instant.now()` 同口径。 */
  readonly occurredAt?: string | number | null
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
    const tenantId = event.tenantId ?? null
    // 冻结基线 `NotifyPolicyService.resolve` 的顺序：静默 → 抑制 → 策略。
    // 先判策略会让「一条策略都没有」的租户跳过静默/抑制判定，返回
    // suppressed=false，与 JVM 的「静默中：<原因>」不一致。
    const silences = await this.store.listSilences(tenantId)
    // JVM 用事件自身的 occurredAt 判定静默，SQL 边界是 starts_at <= t AND ends_at > t。
    const occurredAt = occurredAtMillis(event)
    const active = silences.find((silence) =>
      silence.status === 1
      && Date.parse(silence.startsAt) <= occurredAt
      && Date.parse(silence.endsAt) > occurredAt
      && this.matches(silence.matcher, event),
    )
    if (active !== undefined) {
      // 冻结基线在 reason 前加「静默中：」前缀，前端按整句展示，不能只回原因原文。
      return { plans: [], suppressed: true, reason: `静默中：${active.reason}` }
    }

    const inhibits = await this.store.listInhibits(tenantId)
    const activeAlarms = await this.store.activeAlarmLabels(tenantId)
    if (inhibits.some((rule) => this.inhibits(rule, event, activeAlarms))) {
      return { plans: [], suppressed: true, reason: '被上级告警抑制' }
    }

    const policies = await this.store.enabledPolicies(tenantId)
    if (policies.length === 0) return { plans: [], suppressed: false, reason: null }

    const plans: ResolveResult['plans'] = []
    for (const policy of policies) {
      if (!this.matches(policy.matchConditions, event)) continue
      if (!this.inEffectiveWindow(policy.effectiveWindow, event)) continue
      const groupIds = jsonIds(policy.matchConditions.groupIds)
      if (groupIds.length === 0) continue
      const members = await this.store.membersOfGroups(groupIds, tenantId)
      if (members.length === 0) continue

      // 冻结基线按事件级别选渠道组合，无命中时回退到 level=0 默认档。
      // 少了这一档，只配了「默认渠道」的策略在真实告警级别上永远不发。
      const exact = policy.channels.filter((channel) => Number(channel.level) === Number(event.level))
      const selected = exact.length > 0
        ? exact
        : policy.channels.filter((channel) => Number(channel.level) === 0)
      for (const channel of selected) {
        if (!NOTIFY_CHANNEL_VALUES.has(Number(channel.channel))) continue
        // 冻结基线在单个渠道内对解析后的收件人执行 `distinct()`：同一用户经多个
        // 通知组或角色展开时只投递一次。集合只放行当前渠道，不跨渠道吞掉合法的
        // 短信 / 邮件 / 站内信 / WS 多通道组合。
        const deliveredRecipients = new Set<string>()
        for (const member of members) {
          // ROLE 成员必须展开成具体用户：旧实现把角色 id 当 memberId 传给
          // resolveContact，于是 channel=1/2 去 `system_role` 查不存在的 mobile/email
          // 直接 SQL 报错，channel=3/4 则把「角色 id」当成用户 id 写站内信。
          // 覆盖值按渠道分列：ROLE 成员只有「当前渠道」有覆盖时才直投（覆盖值不属于任何
          // 具体用户），否则展开成 USER 成员，让每个用户用自己的资料或自己的覆盖值。
          const hasOverride = this.overrideOf(member, channel.channel) !== null
          const targets = member.memberType === 'ROLE' && !hasOverride
            ? await this.roleMembers(String(member.memberId), tenantId)
            : [member]
          for (const target of targets) {
            const recipient = await this.resolveContact(target, channel.channel, tenantId)
            if (recipient === null || recipient === '') continue
            if (deliveredRecipients.has(recipient)) continue
            deliveredRecipients.add(recipient)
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
              // A 方案兼容别名：规则层叫 rootObjectName/rootObjectId，渠道层叫
              // deviceName/deviceId。渠道模板沿用规则层命名时也能解析，避免存量
              // 模板静默输出字面量；权威源仍是 alarmContent（规则消息模板渲染结果）。
              rootObjectName: event.variables?.deviceName ?? '',
              rootObjectId: event.variables?.deviceId ?? '',
            }
            const message = render(template, variables)
            plans.push({
              eventId: event.eventId,
              policyId: policy.id === undefined ? '' : String(policy.id),
              // DeliveryPlan 的 level 描述事件级别；默认档 channel.level=0 只参与
              // 渠道选择，不能把真实告警级别改写成 0。
              level: event.level,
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
    const entries = Object.entries(conditions)
    if (entries.length === 0) return true
    return entries.every(([key, expected]) => {
      if (key === 'groupIds') return true
      if (key === 'level') {
        // 冻结 JVM 写的是 `expected?.toString() == event.level.toString()`。`null`
        // 或数组（例如 `[3]` / `[]`）都不会等于标量事件级别。
        return expected !== null
          && expected !== undefined
          && kotlinStringOf(expected) === String(event.level)
      }
      if (key === 'ruleCodes') {
        // 只有集合参与规则编码匹配；非集合视为未限定。空集合同样表示不限制规则。
        if (!Array.isArray(expected)) return true
        const codes = expected
          .filter((value) => value !== null && value !== undefined)
          .map((value) => String(value))
        if (codes.length === 0) return true
        return codes.includes(event.labels?.ruleCode ?? '')
      }
      // 其它键（包括名为 `match` 的键）按事件标签字面比较，不做嵌套展开。
      const actual = event.labels?.[key] ?? null
      const wanted = expected === null || expected === undefined ? null : kotlinStringOf(expected)
      return actual === wanted
    })
  }

  /**
   * JVM `inEffectiveWindow`：startHour/endHour 缺省 0/24，按**事件发生时刻**的 UTC
   * 小时判定，跨零点表示夜间窗口。
   *
   * 用 `getHours()` 会让判定随宿主进程时区漂移：JVM 基线固定 `ZoneOffset.UTC`，
   * 同一事件在 UTC+8 与 UTC 的两台机器上会落进不同窗口。
   */
  private inEffectiveWindow(window: Record<string, unknown> | null | undefined, event: NotifyEvent): boolean {
    if (window === null || window === undefined) return true
    // JVM 对每个字段单独执行 `(value as? Number)?.toInt() ?: 默认值`。
    // 非数字字符串只让该字段回退，不能让整个有效时段失效。
    const from = integerValue(window.startHour) ?? 0
    const to = integerValue(window.endHour) ?? 24
    if (from === 0 && to === 24) return true
    const hour = new Date(occurredAtMillis(event)).getUTCHours()
    return from <= to ? hour >= from && hour < to : hour >= from || hour < to
  }

  /**
   * 冻结基线 `NotifyPolicyStore.inhibited()`：target 匹配当前事件，且存在一条 ACTIVE
   * 告警命中 source matcher 与 `equal_labels` 的每一个标签值。
   *
   * `equal_labels` 为空时 JVM 明确要求不抑制（`equalLabels.isNotEmpty() && …`）：
   * 没有可比的标签，「上级告警」与当前事件之间没有任何绑定关系。
   */
  private inhibits(
    rule: { source: Record<string, unknown>; target: Record<string, unknown>; equalLabels: unknown[] },
    event: NotifyEvent,
    activeAlarms: ReadonlyArray<Record<string, unknown>>,
  ): boolean {
    if (!this.matches(rule.target, event)) return false
    const labels = rule.equalLabels.map(textValue).filter((label) => label !== '')
    if (labels.length === 0) return false
    return labels.every((label) => {
      const value = event.labels?.[label]
      if (value === undefined) return false
      return activeAlarms.some((alarm) => matchesActiveAlarm(alarm, rule.source, label, value))
    })
  }

  /**
   * JVM `NotifyContactResolver.resolve(member, channel, tenantId)`。
   *
   * 冻结基线收 `tenantId` 却没有使用；本实现把它作为收件人解析的硬边界：
   * 角色、用户与成员引用都必须属于当前访问租户（或 NULL 全局用户），
   * 否则一条本租户策略就能经 `member_id` 把别租户的人变成收件人。
   */
  private async roleMembers(roleId: string, tenantId: string | null): Promise<NotifyGroupMember[]> {
    const d = this.dialect
    const b = d.bindings()
    // 绑定顺序必须与 SQL 文本一致：role_id 先出现，角色/用户租户谓词随后。
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      d.sql(
        `SELECT DISTINCT ${d.idColumn('u.id', 'user_id')} FROM system_user_role ur `
        + `JOIN system_users u ON u.id = ur.user_id JOIN system_role r ON r.id = ur.role_id `
        + `WHERE ${d.idEquals('ur.role_id', roleId, b)} `
        + `AND ${d.visibleTenantOf('r.tenant_id', tenantId, b)} `
        + `AND ${d.visibleTenantOf('u.tenant_id', tenantId, b)} `
        + `ORDER BY CAST(u.id AS TEXT)`,
      ),
      b.bindings,
    ))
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

  /** 当前渠道的覆盖值；空串按未配置处理。站内信/WebSocket 不读覆盖值。 */
  private overrideOf(member: NotifyGroupMember, channel: number): string | null {
    if (channel !== 1 && channel !== 2) return null
    const value = channel === 1 ? member.mobileOverride : member.emailOverride
    if (value === null || value === undefined) return null
    const text = String(value).trim()
    return text === '' ? null : text
  }

  /**
   * JVM `NotifyContactResolver.resolve(member, channel, tenantId)`。
   *
   * 冻结基线收 `tenantId` 却没有使用；本实现把它作为收件人解析的硬边界：
   * 角色、用户与成员引用都必须属于当前访问租户（或 NULL 全局用户），
   * 否则一条本租户策略就能经 `member_id` 把别租户的人变成收件人。
   *
   * 覆盖值只改变联系方式，不改变主体归属：先确认被引用的用户/角色对当前租户
   * 可见，再决定用覆盖值还是资料值。顺序反了会让「带覆盖手机号的别租户用户」
   * 绕过归属校验直投。
   *
   * 联系方式覆盖只对短信（1）/ 邮件（2）生效，且按渠道分列：短信取
   * `mobileOverride`，邮件取 `emailOverride`。站内信（3）/ WebSocket（4）不读
   * 覆盖值，必须按 USER 成员的 `memberId` 直投：发送器按十进制字符串校验并定向，
   * 把邮箱或手机号传过去只会被判成无效用户编号。ROLE 成员即使带了覆盖也没有
   * 确定的用户编号，这两种渠道跳过。
   */
  private async resolveContact(member: NotifyGroupMember, channel: number, tenantId: string | null): Promise<string | null> {
    const d = this.dialect
    const b = d.bindings()
    const memberPredicate = d.idEquals('id', String(member.memberId), b)
    if (member.memberType === 'ROLE') {
      // `system_role` 没有 mobile/email 列；带覆盖值的 ROLE 到这里时只要
      // 校验角色归属，联系方式就是覆盖值本身。无覆盖值的 ROLE 在上游
      // 已展开成 USER，不会落到这一支。
      const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
        `SELECT ${d.idColumn('id', 'id')} FROM system_role WHERE ${memberPredicate} `
          + `AND ${d.visibleTenantOf('tenant_id', tenantId, b)} LIMIT 1`,
        b.bindings,
      ))
      if (rows.length === 0) return null
      return this.overrideOf(member, channel)
    }
    // 站内信 / WebSocket（3 / 4）直投用户编号：`id` 在 SQLite 上是 64 位整数列，
    // 驱动按 double 读回会把 19 位雪花号截成 `…000`（实测
    // `2080523674778288136` → `2080523674778288000`），发送器再按数字定向时会投给
    // 不存在的 id。必须走方言的精确文本列。
    const override = this.overrideOf(member, channel)
    const column = channel === 1 ? 'mobile' : channel === 2 ? 'email' : d.idColumn('id')
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT ${column} AS contact, ${d.idColumn('tenant_id', 'tenant_id')} `
        + `FROM system_users WHERE ${memberPredicate} LIMIT 1`,
      b.bindings,
    ))
    const row = rows[0]
    if (row === undefined) {
      // 真正不存在的用户编号代表外部收件人；覆盖值由当前可见通知组持有，可直接投递。
      // 站内信/WS 没有覆盖值时仍返回 null。
      return override
    }
    const ownerTenant = row.tenant_id === null || row.tenant_id === undefined
      ? null
      : String(row.tenant_id)
    const visible = tenantId === null
      ? ownerTenant === null
      : ownerTenant === null || ownerTenant === String(tenantId)
    if (!visible) {
      // user id 已属于另一个租户时仍拒绝，不能靠覆盖值把别租户真实用户变成收件人。
      return null
    }
    if (override !== null) return override
    const value = row.contact
    return value === null || value === undefined ? null : String(value)
  }

  /** JVM `NotifyContactResolver.templateContent(code)`：按前缀路由三张模板表。 */
  private async templateContent(code: string | null | undefined, channel: number): Promise<string> {
    // A 方案：规则动作的「消息模板」是通知正文的唯一权威源，渲染结果以 alarmContent
    // 注入。四个渠道没配正文模板时统一回退到 ${alarmContent}，不再保留「短信/邮件
    // 兜底不含规则消息」的分支 —— 那条分支曾让同一条告警在站内信里带规则正文、
    // 在邮件里却只剩「告警事件：id，级别 n」，用户以为规则消息没有生效。
    // alarm_notify 是系统内置的「外壳模板」（content={{content}}），不是正文模板；
    // 即使被误选为正文模板，下面的 render 也会把 {{content}} 解析成 alarmContent。
    // channel 仍用于下面按前缀/渠道号选模板表，不参与兜底文案。
    const fallback = '${alarmContent}'
    // JVM 用 `isBlank()`：空串与仅含空白的编码都视为未配置模板。
    if (code === null || code === undefined || code.trim() === '') return fallback
    const d = this.dialect
    const { table, rawCode } = templateRefOf(code, channel)
    const b = d.bindings()
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT content FROM ${table} WHERE code = ${b.add(rawCode)} AND status = 1 LIMIT 1`,
      b.bindings,
    ))
    return rows[0]?.content === null || rows[0]?.content === undefined ? fallback : String(rows[0].content)
  }
}

/**
 * 渠道正文模板渲染。三套占位符共用同一份 variables：
 * - `${ident}` / `${a.b}`：策略正文模板语法（JVM `render` 原口径）；
 * - `{{ident}}`：站内信外壳模板 `alarm_notify` 的语法，误选为正文模板时也能解析；
 * - `{ident}`：测试弹窗与运营商短信模板里常见的写法。
 *
 * 单花括号这一支不能省：正文渲染只认前两种时，用户填了 `{deviceName}` 的值也替换不掉。
 * 顺序保证 `{{x}}` 先被第二支整段吃掉，不会被拆成两个 `{x}`。
 * 未提供的 key 与 JVM `render` 一样收集后明确失败，避免半成品通知继续投递。
 *
 * 权威写法：渠道模板正文用 `${alarmContent}` 引用规则消息模板的渲染结果；
 * `${deviceName}` / `${rootObjectName}` 等是兼容别名，只用于存量模板不静默失效。
 */
export function render(template: string, variables: Readonly<Record<string, unknown>>): string {
  const missing = new Set<string>()
  const rendered = template.replace(/\$\{([A-Za-z0-9_.-]+)\}|\{\{([A-Za-z0-9_.-]+)\}\}|\{([A-Za-z0-9_.-]+)\}/g,
    (whole: string, dollarKey: string | undefined, braceKey: string | undefined, singleKey: string | undefined) => {
      const key = dollarKey ?? braceKey ?? singleKey
      if (key === undefined) return whole
      if (!Object.hasOwn(variables, key)) {
        missing.add(key)
        return whole
      }
      const value = variables[key]
      return value === undefined || value === null ? '' : variableText(variables, key)
    })
  if (missing.size > 0) throw new Error(`消息模板缺少变量：${[...missing].join(', ')}`)
  // 冻结 JVM 在缺变量校验之后执行 `take(2000)`；JS 的 slice 同样按 UTF-16 单元截断。
  return rendered.slice(0, 2000)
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
  const pattern = /\$\{([A-Za-z0-9_.-]+)\}|\{\{([A-Za-z0-9_.-]+)\}\}|\{([A-Za-z0-9_.-]+)\}/g
  for (const match of template.matchAll(pattern)) {
    const key = match[1] ?? match[2] ?? match[3]
    if (key === undefined || Object.prototype.hasOwnProperty.call(params, key)) continue
    const value = variables[key]
    params[key] = value === undefined || value === null ? '' : variableText(variables, key)
  }
  return params
}

/**
 * 模板变量的文本形态。
 *
 * `/dispatch` 请求体经 `parseJsonPreservingIntegers()`：19 位整数在值上已经舍过，
 * 原文只记在「父容器 + 槽位」旁表里。直接 `String(value)` 会让短信模板参数与
 * 渲染正文都拿到 `…8000`；这里先查旁表。读侧若交来 `JSON.rawJSON` 标记（库里
 * 的 jsonb 原文），`String(标记)` 会抛 `TypeError`，所以也先取 token 原文。
 */
function variableText(variables: Readonly<Record<string, unknown>>, key: string): string {
  return exactIntegerTextAt(variables, key)
    ?? jsonTokenText(variables[key])
    ?? String(variables[key])
}

/**
 * `groupIds` 可能来自请求体（数组）或旧库里的 JSON 文本。
 *
 * 读侧交给这里的值已经过 `parseJsonPreservingNumbers()`：19 位整数是
 * `JSON.rawJSON` 标记，`String(标记)` 会抛 `TypeError: No default value`。
 * 先用 `jsonTokenText()` 取原文，再按十进制判据过滤。
 */
function jsonIds(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(textValue).filter((id) => /^\d+$/.test(id))
  }
  if (typeof value !== 'string') return []
  try {
    // 旧行可能把整个数组再编码成文本；这一支同样要保真，否则 19 位整数
    // 会在普通 `JSON.parse()` 时舍成附近另一个值。
    const parsed: unknown = parseJsonPreservingNumbers(value)
    return Array.isArray(parsed)
      ? parsed.map(textValue).filter((id) => /^\d+$/.test(id))
      : []
  } catch {
    return []
  }
}

/** 冻结基线 `NotifyChannels.ALL`：短信 / 邮件 / 站内信 / WebSocket。 */
const NOTIFY_CHANNEL_VALUES: ReadonlySet<number> = new Set([1, 2, 3, 4])

/** 事件发生时刻：显式值时按 ISO 文本或毫秒解析，缺省与 JVM `Instant.now()` 同口径。 */
function occurredAtMillis(event: NotifyEvent): number {
  const value = event.occurredAt
  if (value === null || value === undefined) return Date.now()
  if (typeof value === 'number') return Number.isFinite(value) ? value : Date.now()
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

/**
 * 冻结基线 `sourceActiveWithLabel()`：按标签对应的列查一条 ACTIVE 告警。
 *
 * 只认 `deviceId` / `ruleCode` / `alarmLevel` 三个列；matcher 里带 `level` 时
 * 还要比告警级别。未知标签在 JVM 上直接返回 false（不查库），这里保持同一判据。
 */
function matchesActiveAlarm(
  alarm: Record<string, unknown>,
  source: Record<string, unknown>,
  label: string,
  value: string,
): boolean {
  const columnValue = label === 'deviceId'
    ? alarm.deviceId ?? alarmLabelsOf(alarm).deviceId
    : label === 'ruleCode'
      ? alarm.ruleCode ?? alarmLabelsOf(alarm).ruleCode
      : label === 'alarmLevel'
        ? alarm.alarmLevel ?? alarmLabelsOf(alarm).alarmLevel
        : undefined
  if (columnValue === undefined || columnValue === null) return false
  if (textValue(columnValue) !== value) return false
  const expectedLevel = source.level
  if (expectedLevel === undefined || expectedLevel === null) return true
  if (alarm.alarmLevel === undefined || alarm.alarmLevel === null) return false
  // 冻结 SQL 对 TEXT 列执行 `alarm_level=?`，不能把 "03" 与 3、"WARN" 与自身都折算成数字。
  return textValue(alarm.alarmLevel) === textValue(expectedLevel)
}

/** Kotlin `Any.toString()` 的 JSON 值近似：数组 `[a, b]`，映射 `{k=v}`。 */
function kotlinStringOf(value: unknown): string {
  const token = jsonTokenText(value)
  if (token !== undefined) return token
  if (Array.isArray(value)) {
    return `[${value.map((item) => kotlinStringOf(item)).join(', ')}]`
  }
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}=${kotlinStringOf(item)}`)
      .join(', ')}}`
  }
  return String(value)
}

/** 保真数字标记 → 原文，其余值按 JS 字符串规则。 */
function textValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  return jsonTokenText(value) ?? String(value)
}

/** 保真数字标记 → 数值，普通值走 `Number()`。 */
function numericValue(value: unknown): number {
  const token = jsonTokenText(value)
  return token === undefined ? Number(value) : Number(token)
}

/** Kotlin `(value as? Number)?.toInt()`：只接受数字 token，小数向零截断。 */
function integerValue(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null
  const token = jsonTokenText(value)
  if (token === undefined) return null
  const numeric = Number(token)
  return Number.isFinite(numeric) ? Math.trunc(numeric) : null
}

function alarmLabelsOf(row: Record<string, unknown>): Record<string, string> {
  const dedupKey = row.dedupKey
  if (dedupKey === null || dedupKey === undefined) return {}
  const parsed = typeof dedupKey === 'string'
    ? parseJsonPreservingNumbers(dedupKey)
    : dedupKey
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, textValue(value)]),
  )
}
