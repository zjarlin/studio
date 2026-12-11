/**
 * 模板「测试发送」内核：用与通知策略**完全相同**的投递链路发一条消息。
 *
 * 旧芋道三类模板列表页都有「测试」按钮，但它调用的 `send-mail` / `send-sms`
 * 端点只往日志表插一行假成功记录，根本不碰 SMTP / 短信网关；站内信那一支更是
 * 从来没有对应端点。这里不复活那三个假端点，而是直接构造一条 `DeliveryPlan`
 * 交给发送器 —— 宿主装配时拿到 `DefaultNotifyChannelSender` 单例并 `setDelegate()`
 * 成 `RuntimeNotifyChannelSender`（不能用绑定替换，否则提前实例化的本服务拿不到，
 * 见 `notify-channel-sender.ts` 的说明），所以测试走的就是告警派发的真链路：
 *
 * | channel | 表 | 真投递 |
 * | --- | --- | --- |
 * | 1 短信 | `system_sms_template` | HTTP 网关 → `system_sms_log` |
 * | 2 邮件 | `system_mail_template` | SMTP → `system_mail_log` |
 * | 3 站内信 | `system_notify_template` | 写 `system_user_message` |
 *
 * 三条不变式：
 *  1. 正文由所选模板的 `content` + 用户填的参数渲染，不是写死的告警文案；
 *  2. `templateCode` 带渠道前缀，发送器据此读取标题 / 服务商模板编号 / 渠道配置；
 *  3. 发送器返回什么就回什么，失败如实报错，绝不假 SENT。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { TEMPLATE_PREFIX } from '../../shared/index.ts'
import { alertSql, type AlertSql } from '../sql.ts'
import type { DeliveryPlan } from './delivery-repository.ts'
import {
  DefaultNotifyChannelSender,
  renderNotifyTemplate,
  type NotifyChannelSender,
} from './notify-channel-sender.ts'

type TestDb = Pick<Db, 'connection' | 'query' | 'client'>

/** 只支持三类有正文模板的渠道；WebSocket 弹窗没有模板，不在本端点范围内。 */
export type TemplateTestChannel = 1 | 2 | 3

export interface TemplateTestInput {
  readonly channel: TemplateTestChannel
  readonly code: string
  readonly recipient: string
  readonly params: Readonly<Record<string, string>>
}

export interface TemplateTestResult {
  readonly ok: boolean
  readonly externalId: string | null
  readonly error: string | null
  /** 渲染后的正文，回给弹窗让用户确认「发出去的到底是什么」。 */
  readonly rendered: string
}

const TABLE_OF: Record<TemplateTestChannel, string> = {
  1: 'system_sms_template',
  2: 'system_mail_template',
  3: 'system_notify_template',
}

const CHANNEL_LABEL: Record<TemplateTestChannel, string> = {
  1: '短信',
  2: '邮件',
  3: '站内信',
}

@Single()
export class NotifyTemplateTestService {
  private readonly dialect: AlertSql

  constructor(
    @inject(GRM_DB) private readonly db: TestDb,
    /**
     * **类 token**，不是接口 Symbol：宿主把 `DefaultNotifyChannelSender` 替换成
     * 真投递实现后，这里拿到的就是同一条策略链路用的发送器。
     */
    @inject(DefaultNotifyChannelSender) private readonly sender: NotifyChannelSender,
  ) {
    this.dialect = alertSql(db)
  }

  async test(input: TemplateTestInput, tenantId: string | null): Promise<TemplateTestResult> {
    const code = input.code.trim()
    if (code === '') {
      return { ok: false, externalId: null, error: '模板编码不能为空', rendered: '' }
    }
    const recipient = input.recipient.trim()
    if (recipient === '') {
      return { ok: false, externalId: null, error: '收件人不能为空', rendered: '' }
    }
    const template = await this.templateContent(input.channel, code)
    if (template === null) {
      return {
        ok: false,
        externalId: null,
        error: `${CHANNEL_LABEL[input.channel]}模板不存在：${code}`,
        rendered: '',
      }
    }
    const rendered = renderNotifyTemplate(template, input.params)
    const plan: DeliveryPlan = {
      eventId: `template-test-${crypto.randomUUID()}`,
      // 测试不走策略：`policyId` 留空即可。发送器的 templateCodeOf() 先读 plan 上
      // 的前缀编码，只有为空时才回查 iot_notify_policy_channel，所以这里不会误查。
      policyId: '',
      level: 3,
      channel: input.channel,
      recipient,
      message: rendered,
      templateCode: `${TEMPLATE_PREFIX[input.channel]}:${code}`,
      // 短信渠道要把弹窗填的参数原样送服务商（阿里云 TemplateParam），
      // 渲染后的 message 不能替代它 —— 否则网关收到 `{}` 会判模板非法。
      templateParams: input.params,
      repeatIntervalSeconds: null,
    }
    const result = await this.sender.send(plan, tenantId)
    return {
      ok: result.ok,
      externalId: result.externalId,
      error: result.error,
      rendered,
    }
  }

  private async templateContent(channel: TemplateTestChannel, code: string): Promise<string | null> {
    const b = this.dialect.bindings()
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT content FROM ${TABLE_OF[channel]} WHERE code = ${b.add(code)} LIMIT 1`,
      b.bindings,
    ))
    const content = rows[0]?.content
    return content === null || content === undefined ? null : String(content)
  }
}
