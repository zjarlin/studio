/**
 * 通知渠道发送器：`DefaultNotifyChannelSender` 的 TS 对应。
 *
 * JVM 基线（javap 抽取）的渠道分支：
 * - 1 短信：未装配 → failed('短信渠道未装配...')
 * - 2 邮件：未装配 → failed('邮件渠道未装配...')
 * - 3 站内信：`NotifyMessagePublisher.publishInCurrentTransaction` 真落库，
 *   templateCode='alarm_notify'、title='告警通知'、params={content: message}
 * - 4 WebSocket：`ok('ws:' + eventId)`，不真发（由 WS Hub 广播负责）
 *
 * TS 侧站内信不复用 `MessageWriteService.sendNotify()`：那一条要求 `HttpContext`
 * 做审计与租户解析，而投递器是后台/请求无关的端口。这里按 JVM 同构的字段直接
 * INSERT `system_user_message`，模板不存在时回退到告警消息本身（不静默丢弃）。
 */
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { alertSql, type AlertSql } from '../sql.ts'
import type { DeliveryPlan } from './delivery-repository.ts'

export interface SendResult {
  readonly ok: boolean
  readonly externalId: string | null
  readonly error: string | null
}

export interface NotifyChannelSender {
  send(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult>
}

type SenderDb = Pick<Db, 'connection' | 'query' | 'client'>

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const DEFAULT_NOTIFY_CHANNEL_SENDER: ServiceToken<DefaultNotifyChannelSender> =
  Symbol.for('zjarlin.iot-alert.notify-channel-sender') as ServiceToken<DefaultNotifyChannelSender>

@Single(DEFAULT_NOTIFY_CHANNEL_SENDER)
export class DefaultNotifyChannelSender implements NotifyChannelSender {
  private readonly dialect: AlertSql
  /**
   * 真投递实现由宿主在 HostPorts 阶段用 `setDelegate()` 注入（见本方法注释）。
   *
   * 为什么是「可变 delegate」而不是让宿主 `bindInstance(DefaultNotifyChannelSender, runtime)`
   * 替换绑定：容器桥接的 `publishDecoratedProviders()` 在**每次** `bindInstance` 时都会把
   * 依赖已满足的 `@Single` 服务 `container.get()` 出来实例化并缓存。宿主注入 `GRM_DB`
   * 的那一刻（before-app），`NotificationDispatcher` / `NotifyTemplateSendService` 就已
   * 被实例化，并把当时的 `DefaultNotifyChannelSender` 单例引用冻在字段里；宿主晚一步
   * 替换绑定，已构造的消费者不会重新注入 —— 症状就是策略投递与模板测试都拿到默认实现，
   * 邮件/短信报「渠道未装配」。这与 `NotifySocketPort.setHub()` 是同一个时序问题：
   * 用同一个稳定实例的字段承载晚到的实现，就能绕开绑定顺序。
   */
  private delegate: NotifyChannelSender | null = null

  constructor(@inject(GRM_DB) private readonly db: SenderDb) {
    this.dialect = alertSql(db)
  }

  /** 宿主注入真投递实现；传 null 退回本类的默认（未装配）行为。 */
  setDelegate(delegate: NotifyChannelSender | null): void {
    this.delegate = delegate
  }

  async send(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult> {
    if (this.delegate !== null) return this.delegate.send(plan, tenantId)
    if (plan.channel === 1) {
      return { ok: false, externalId: null, error: '短信渠道未装配：宿主需实现短信发送器' }
    }
    if (plan.channel === 2) {
      return { ok: false, externalId: null, error: '邮件渠道未装配：宿主需实现邮件发送器' }
    }
    if (plan.channel === 3) return await this.sendInApp(plan, tenantId)
    if (plan.channel === 4) {
      return { ok: true, externalId: `ws:${plan.eventId}`, error: null }
    }
    return { ok: false, externalId: null, error: `未知渠道：${plan.channel}` }
  }

  private async sendInApp(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult> {
    const userId = decimalUserId(plan.recipient)
    if (userId === null) {
      return { ok: false, externalId: null, error: `站内信收件人不是有效用户编号：${plan.recipient.slice(0, 40)}` }
    }
    const d = this.dialect
    const b = d.bindings()
    // `system_user_message.id` 是 bigint：此前用 `${Date.now()}-${random}` 当主键，
    // PG 直接报 invalid input syntax for type bigint。统一走项目雪花号（十进制字符串）。
    const id = legacyIdGenerator.next()
    // 冻结 `NotifyMessagePublisherImpl.publishInCurrentTransaction()` 以策略编号作
    // sourceId，actorUserId 为空，因此 creator/updater 保持 NULL；收件用户只写 user_id。
    const policyId = String(plan.policyId ?? '')
    const sourceId = /^\d+$/.test(policyId) ? policyId : null
    try {
      // 冻结 `NotifyMessagePublisherImpl` 在模板不存在时抛错，由发送器转成 FAILED；
      // 交付迁移 `V20261119_190000__iot_alarm_notify_template` 保证内置外壳存在。
      const template = await this.templateContent(tenantId)
      const content = renderNotifyTemplate(template, { content: plan.message })
      namedResultOf(await this.db.client().rawSql(
        d.sql(
          `INSERT INTO system_user_message(id, create_time, update_time, creator, updater, `
          + `tenant_id, user_id, type, source_id, urgent_status, title, content, params, read_status, read_time) `
          + `VALUES (${b.add(id)},${d.nowExpr()},${d.nowExpr()},${b.add(null)},${b.add(null)},`
          + `${b.add(tenantId)},${b.add(userId)},'alarm_notify',${b.add(sourceId)},${b.add(null)},`
          // PG 上 content 是 VARCHAR(255)、params 是 JSONB：模板渲染出的告警正文会
          // 撑爆前者（22001），JS 字符串直接绑后者会报 42804。SQLite 侧两列是 TEXT，
          // 只需截断、不需要 cast。占位符由 b.add 生成，jsonParam 只追加 ::jsonb，
          // 与 alarm-event-outbox / notify-repository 的写法一致，不会和 d.sql() 的
          // 裸 ? 改写冲突。
          + `${b.add('告警通知')},${b.add(clip(content))},`
          + `${d.jsonParam(b.add(JSON.stringify({ content: plan.message })))},`
          // `read_status` 在 PG 上是 boolean（NOT NULL DEFAULT false），SQLite 上是
          // INTEGER。绑定 JS false 让两种方言各自落成正确类型；写裸 0 会在 PG 上报
          // 「字段 read_status 的类型为 boolean, 但表达式的类型为 integer」。
          + `${b.add(false)},${b.add(null)})`,
        ),
        b.bindings,
      ))
      return { ok: true, externalId: id, error: null }
    } catch (error) {
      return { ok: false, externalId: null, error: `站内信发布失败：${errorMessage(error)}` }
    }
  }

  /** 读取内置 `alarm_notify` 外壳；模板不存在时与 JVM publisher 一样明确失败。 */
  private async templateContent(tenantId: string | null): Promise<string> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT content FROM system_notify_template WHERE code = ${b.add('alarm_notify')} LIMIT 1`,
      b.bindings,
    ))
    const content = rows[0]?.content
    if (content === null || content === undefined) throw new Error('消息模板不存在')
    return String(content)
  }
}

/** 用户编号按十进制原文校验，保留 bigint 精度；0 与负数不是有效收件人。 */
export function decimalUserId(value: string): string | null {
  if (!/^\d+$/.test(value)) return null
  const normalized = value.replace(/^0+(?=\d)/, '')
  return normalized === '0' ? null : normalized
}

/** 与 `MessageWriteService.renderNotifyTemplate` 同口径的三套占位符。 */
export function renderNotifyTemplate(template: string, params: Readonly<Record<string, unknown>>): string {
  return template.replace(/\{\{([A-Za-z0-9_.-]+)\}\}|\$\{([A-Za-z0-9_.-]+)\}|\{([A-Za-z0-9_.-]+)\}/g,
    (_whole, a: string | undefined, b: string | undefined, c: string | undefined) => {
      const key = a ?? b ?? c
      if (key === undefined) return _whole
      const value = params[key]
      return value === undefined || value === null ? '' : String(value)
    })
}


/** `system_user_message.content` 在 PG 上是 VARCHAR(255)，模板渲染结果需要截断。 */
function clip(value: string, max = 240): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
