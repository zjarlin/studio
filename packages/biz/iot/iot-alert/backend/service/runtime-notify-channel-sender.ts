/**
 * 真投递版通知渠道发送器：把「通知策略里配的渠道 + 模板 + 通知组人员」真正投出去。
 *
 * 本包的 `DefaultNotifyChannelSender` 只有站内信是真落库，短信/邮件是硬编码 FAILED，
 * WebSocket 是假 SENT。宿主拿到 `DefaultNotifyChannelSender` 单例后 `setDelegate(this)`
 * 注入本实现（不用 bindInstance 替换绑定 —— 提前实例化的消费者会冻住旧引用），四档各自闭环：
 *
 * | 渠道 | 落地 |
 * | --- | --- |
 * | 1 短信 | 读 `system_sms_channel` + 模板的 api_template_id → HTTP 网关 → `system_sms_log` |
 * | 2 邮件 | 读 `system_mail_account` + 模板 title → SMTP → `system_mail_log` |
 * | 3 站内信 | 委托本包 `DefaultNotifyChannelSender`（写 `system_user_message`），不复制逻辑 |
 * | 4 WS 弹窗 | 按 `recipient`（用户编号）经 `NotifySocketPort` 定向推，离线如实标 FAILED |
 *
 * 三条原则：
 *  1. 不管成功失败都写发送记录，用户在「短信记录 / 邮件记录 / 投递回执」菜单里
 *     能直接看到收件人、正文与失败原因；
 *  2. 未配置账号/渠道/模板时回明确错误，绝不假 SENT；
 *  3. 所有外部调用都 try/catch，异常转成一条带原因的失败记录，不让派发器炸掉。
 */
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { TEMPLATE_PREFIX } from '../../shared/index.ts'
import { alertSql, type AlertSql } from '../sql.ts'
import type { DeliveryPlan } from './delivery-repository.ts'
import {
  DefaultNotifyChannelSender,
  type NotifyChannelSender,
  type SendResult,
} from './notify-channel-sender.ts'
import { NOTIFY_SOCKET_PORT, type NotifySocketPort } from './notify-socket-port.ts'
import { sendSmtpMail, type SmtpAccount } from './smtp-client.ts'
import {
  sendSmsViaGateway,
  type SmsChannelConfig,
  type SmsGatewayResult,
} from './sms-gateway.ts'

type NotifyDb = Pick<Db, 'connection' | 'query' | 'client'>

/** Kotlin 侧 `MailConstants.MAIL_SEND_SUCCESS` / `SmsSendStatusEnum.SUCCESS`。 */
const SEND_SUCCESS = 10
const SEND_FAILURE = 20
const ADMIN_USER_TYPE = 1
const SMS_RECEIVE_STATUS_INIT = 0

interface TemplateRef {
  readonly prefix: string
  readonly rawCode: string
  readonly table: string
}

interface MailTemplateMeta {
  readonly id: string | null
  readonly title: string
  readonly nickname: string | null
  readonly accountId: string | null
}

interface SmsTemplateMeta {
  readonly id: string | null
  readonly apiTemplateId: string | null
  readonly channelId: string | null
  readonly type: number | null
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const result = String(value)
  return result === '' ? null : result
}

/** SQLite 的 INTEGER 0/1、PG 的 boolean、驱动可能给的 't'/'1' 统一成布尔。 */
function bool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * PG 的 JSON 列是 `jsonb`，把 JS 字符串绑上去会报 42804
 * （`column ... is of type jsonb but expression is of type text`）；SQLite 侧是 TEXT，
 * 原样绑定即可。占位符已由 `bindings()` 编号，这里只在片段后追加 cast —— 不能改用
 * `AlertSql.jsonParam()`：那个返回裸 `?`，与 `b.add()` 生成的 `$n` 混在同一条
 * 语句里会被 `d.sql()` 重新编号，参数全部错位。
 */
function jsonSlot(d: AlertSql, slot: string): string {
  return d.isSqlite ? slot : `${slot}::jsonb`
}

/**
 * 芋道日志表在 PG 上多处是 `VARCHAR(255)`：邮件 content/title/send_exception、
 * 短信 template_content/api_send_msg 都是。模板渲染出的告警正文或 SMTP 多行应答
 * 很容易超过 255，直接写会报 22001 并把「已经发出去的信」判成投递失败。
 * SQLite 侧是 TEXT 不受限，但两侧统一截断，行为一致。
 */
function clip(value: string | null, max = 240): string | null {
  if (value === null) return null
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

/** DeliveryPlan 的参数可能来自告警变量（数字/对象），网关 TemplateParam 一律要字符串。 */
function stringParamsOf(value: Readonly<Record<string, unknown>> | undefined): Record<string, string> {
  if (value === undefined || value === null) return {}
  const params: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    params[key] = item === undefined || item === null ? '' : String(item)
  }
  return params
}

/** `templateCode` 带前缀时按前缀分表；无前缀时按渠道号补（与 resolve 的兜底同口径）。 */
function templateRefOf(code: string | null, channel: number): TemplateRef {
  if (code !== null && code !== '') {
    const colon = code.indexOf(':')
    if (colon > 0) {
      const prefix = code.slice(0, colon)
      if (prefix === TEMPLATE_PREFIX[1] || prefix === TEMPLATE_PREFIX[2] || prefix === TEMPLATE_PREFIX[3]) {
        return {
          prefix,
          rawCode: code.slice(colon + 1),
          table: prefix === TEMPLATE_PREFIX[1] ? 'system_sms_template'
            : prefix === TEMPLATE_PREFIX[2] ? 'system_mail_template'
              : 'system_notify_template',
        }
      }
    }
  }
  const prefix = TEMPLATE_PREFIX[channel] ?? 'notify'
  return {
    prefix,
    rawCode: code ?? '',
    table: prefix === 'sms' ? 'system_sms_template'
      : prefix === 'mail' ? 'system_mail_template' : 'system_notify_template',
  }
}

@Single()
export class RuntimeNotifyChannelSender implements NotifyChannelSender {
  private readonly dialect: AlertSql
  private readonly fallback: NotifyChannelSender

  constructor(
    @inject(GRM_DB) private readonly db: NotifyDb,
    @inject(NOTIFY_SOCKET_PORT) private readonly sockets: NotifySocketPort,
    /**
     * 站内信仍走本包实现，避免把 `system_user_message` 的写入口径复制第二份。
     *
     * `@unmanaged()`：这一位只给单元用例替换夹具，生产装配由上面的 `db` 造出
     * `DefaultNotifyChannelSender(db)`，容器不需要为它找绑定。
     */
    @unmanaged() fallback?: NotifyChannelSender,
  ) {
    this.dialect = alertSql(db)
    this.fallback = fallback ?? new DefaultNotifyChannelSender(db)
  }

  async send(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult> {
    try {
      switch (plan.channel) {
        case 1: return await this.sendSms(plan)
        case 2: return await this.sendMail(plan)
        case 3: return await this.fallback.send(plan, tenantId)
        case 4: return this.sendWebSocket(plan)
        default: return { ok: false, externalId: null, error: `未知渠道：${plan.channel}` }
      }
    } catch (error) {
      return { ok: false, externalId: null, error: `通知投递异常：${errorMessage(error)}` }
    }
  }

  /**
   * plan 正常路径带 `templateCode`；重试路径（`pendingPlans()`）从回执表读不到它，
   * 回查渠道行补上。注意 `iot_notify_delivery` 没有 level 列，重试 plan 的 level 恒为 0，
   * 所以这里**不能**把 level 加进 WHERE —— 否则永远查不到，重试时模板编码始终为 null。
   * 只按 (policyId, channel) 取该渠道第一行；后期真做重试时可在回执表补 level 列再收紧。
   */
  private async templateCodeOf(plan: DeliveryPlan): Promise<string | null> {
    const direct = plan.templateCode
    if (direct !== null && direct !== undefined && direct !== '') return direct
    const policyId = String(plan.policyId ?? '')
    if (!/^\d+$/.test(policyId)) return null
    const d = this.dialect
    const b = d.bindings()
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      d.sql(`SELECT template_code FROM iot_notify_policy_channel `
        + `WHERE ${d.idEquals('policy_id', policyId, b)} `
        + `AND channel = ${b.add(plan.channel)} ORDER BY id LIMIT 1`),
      b.bindings,
    ))
    return text(rows[0]?.template_code)
  }

  private async firstRow<T extends Record<string, unknown>>(
    sql: string,
    bindings: readonly unknown[],
  ): Promise<T | null> {
    const { rows } = namedResultOf<T>(await this.db.client().rawSql(this.dialect.sql(sql), bindings))
    return rows[0] ?? null
  }

  private async mailTemplateMeta(rawCode: string): Promise<MailTemplateMeta | null> {
    if (rawCode === '') return null
    const b = this.dialect.bindings()
    const row = await this.firstRow<Record<string, unknown>>(
      `SELECT ${this.dialect.idColumn('id', 'id')}, ${this.dialect.idColumn('account_id', 'account_id')}, `
      + `title, nickname FROM system_mail_template WHERE code = ${b.add(rawCode)} LIMIT 1`,
      b.bindings,
    )
    if (row === null) return null
    return {
      id: text(row.id),
      title: text(row.title) ?? '告警通知',
      nickname: text(row.nickname),
      accountId: text(row.account_id),
    }
  }

  private async smsTemplateMeta(rawCode: string): Promise<SmsTemplateMeta | null> {
    if (rawCode === '') return null
    const b = this.dialect.bindings()
    const row = await this.firstRow<Record<string, unknown>>(
      `SELECT ${this.dialect.idColumn('id', 'id')}, ${this.dialect.idColumn('channel_id', 'channel_id')}, `
      + `api_template_id, type FROM system_sms_template WHERE code = ${b.add(rawCode)} LIMIT 1`,
      b.bindings,
    )
    if (row === null) return null
    return {
      id: text(row.id),
      apiTemplateId: text(row.api_template_id),
      channelId: text(row.channel_id),
      type: row.type === null || row.type === undefined ? null : Number(row.type),
    }
  }

  /** 模板指定了账号就按它取；没指定取库里第一条可用账号。password 只能裸 SQL 读。 */
  private async mailAccount(accountId: string | null): Promise<SmtpAccount | null> {
    const d = this.dialect
    const b = d.bindings()
    const where = accountId !== null ? `WHERE ${d.idEquals('id', accountId, b)}` : ''
    const row = await this.firstRow<Record<string, unknown>>(
      `SELECT ${d.idColumn('id', 'id')}, mail, username, password, host, port, `
      + `ssl_enable, starttls_enable FROM system_mail_account ${where} ORDER BY id LIMIT 1`,
      b.bindings,
    )
    if (row === null) return null
    const host = text(row.host)
    const mail = text(row.mail)
    const port = Number(row.port ?? 0)
    if (host === null || mail === null || !Number.isFinite(port) || port <= 0) return null
    return {
      host,
      port,
      sslEnable: bool(row.ssl_enable),
      starttlsEnable: bool(row.starttls_enable),
      username: text(row.username),
      password: text(row.password),
      mail,
      nickname: null,
    }
  }

  /**
   * 模板指定了渠道就按它取；没指定取第一条。
   * 刻意不按 status 过滤：存量库里芋道习惯用 0 表示开启，硬过滤会把已配渠道全挡掉。
   */
  private async smsChannel(channelId: string | null): Promise<SmsChannelConfig | null> {
    const d = this.dialect
    const b = d.bindings()
    const where = channelId !== null ? `WHERE ${d.idEquals('id', channelId, b)}` : ''
    const row = await this.firstRow<Record<string, unknown>>(
      `SELECT ${d.idColumn('id', 'id')}, code, signature, api_key, api_secret, callback_url `
      + `FROM system_sms_channel ${where} ORDER BY id LIMIT 1`,
      b.bindings,
    )
    if (row === null) return null
    return {
      id: text(row.id) ?? '',
      code: text(row.code) ?? '',
      signature: text(row.signature) ?? '',
      apiKey: text(row.api_key),
      apiSecret: text(row.api_secret),
      callbackUrl: text(row.callback_url),
    }
  }

  /** 反查手机号对应的用户编号，让「短信记录」能显示收件人而不只是一串号码。 */
  private async userIdOfMobile(mobile: string): Promise<string | null> {
    const b = this.dialect.bindings()
    const row = await this.firstRow<Record<string, unknown>>(
      `SELECT ${this.dialect.idColumn('id', 'id')} FROM system_users WHERE mobile = ${b.add(mobile)} LIMIT 1`,
      b.bindings,
    )
    return row === null ? null : text(row.id)
  }

  private async sendMail(plan: DeliveryPlan): Promise<SendResult> {
    const code = await this.templateCodeOf(plan)
    const ref = templateRefOf(code, 2)
    const meta = ref.table === 'system_mail_template' ? await this.mailTemplateMeta(ref.rawCode) : null
    const title = meta?.title ?? '告警通知'
    const account = await this.mailAccount(meta?.accountId ?? null)

    let error: string | null = null
    let messageId: string | null = null
    if (account === null) {
      error = `邮件账号未配置或不完整：请在「邮件账号」菜单里填 SMTP 服务器、端口与发件邮箱${meta?.accountId ? `（模板指定的账号 ${meta.accountId} 不存在）` : ''}`
    } else {
      try {
        // 发件人显示名优先取邮件模板的 nickname；模板没填才回退到账号的「用户名」
        // （账号 username 是可自定义的发件人名称，不是 SMTP 认证名 —— 认证名在
        //  smtp-client 里固定用 account.mail 原值）。
        const result = await sendSmtpMail(
          { ...account, nickname: meta?.nickname ?? account.username ?? null },
          { to: plan.recipient, subject: title, text: plan.message },
        )
        messageId = result.messageId
      } catch (cause) {
        error = `SMTP 发送失败：${errorMessage(cause)}`
      }
    }

    // 发送记录是旁路观测，不是投递结论。它写失败（表结构差异、字段超长、磁盘满）
    // 都必须如实保留 SMTP 的真实应答：否则「信已发出、回执却 FAILED」会误导重试，
    // 后期接上重试时甚至会重复投递。日志缺失可在「邮件记录」菜单里直接看出来。
    await this.safeWriteLog(() => this.writeMailLog({
      recipient: plan.recipient,
      title,
      content: plan.message,
      accountId: meta?.accountId ?? null,
      fromMail: account?.mail ?? null,
      templateId: meta?.id ?? null,
      ok: error === null,
      messageId,
      exception: error,
    }))

    return error === null
      ? { ok: true, externalId: messageId, error: null }
      : { ok: false, externalId: null, error }
  }

  private async sendSms(plan: DeliveryPlan): Promise<SendResult> {
    const code = await this.templateCodeOf(plan)
    const ref = templateRefOf(code, 1)
    const meta = ref.table === 'system_sms_template' ? await this.smsTemplateMeta(ref.rawCode) : null
    const channel = await this.smsChannel(meta?.channelId ?? null)
    const userId = await this.userIdOfMobile(plan.recipient)
    // 阿里云 TemplateParam 要求值为字符串；告警变量里可能是数字或对象。
    const templateParams = stringParamsOf(plan.templateParams)

    let gateway: SmsGatewayResult
    if (channel === null) {
      gateway = {
        ok: false,
        externalId: null,
        apiSendCode: 'NO_CHANNEL',
        apiSendMsg: `短信渠道未配置${meta?.channelId ? `（模板指定的渠道 ${meta.channelId} 不存在）` : ''}：请在「短信渠道」菜单里添加`,
      }
    } else {
      gateway = await sendSmsViaGateway(channel, {
        mobile: plan.recipient,
        content: plan.message,
        apiTemplateId: meta?.apiTemplateId ?? null,
        templateCode: ref.rawCode || null,
        templateParams,
      })
    }

    await this.safeWriteLog(() => this.writeSmsLog({
      recipient: plan.recipient,
      userId,
      content: plan.message,
      templateCode: ref.rawCode || null,
      templateId: meta?.id ?? null,
      templateType: meta?.type ?? null,
      templateParams,
      apiTemplateId: meta?.apiTemplateId ?? null,
      channelId: channel?.id ?? null,
      channelCode: channel?.code ?? null,
      gateway,
    }))

    return gateway.ok
      ? { ok: true, externalId: gateway.externalId ?? `sms:${legacyIdGenerator.next()}`, error: null }
      : { ok: false, externalId: null, error: `${gateway.apiSendCode}: ${gateway.apiSendMsg}` }
  }

  private sendWebSocket(plan: DeliveryPlan): SendResult {
    const userId = Number(plan.recipient)
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return { ok: false, externalId: null, error: `WebSocket 收件人不是有效用户编号：${plan.recipient}` }
    }
    // 帧型沿用告警事件（前端 useAlarmSocket 按 topic 弹通知），只是由 Hub 按 userId 定向发。
    // `notifyDelivery` 让前端把这条与全局告警广播区分开：不推进重连游标、用模板
    // 渲染后的 alarmContent 当正文。payload 同时带 content / title / alarmLevel 兼容取值口径。
    const sent = this.sockets.sendToUser(userId, {
      type: 'iot.fault-alarm.created',
      payload: {
        eventId: `${plan.eventId}:notify:${userId}`,
        level: plan.level,
        channel: 4,
        notifyDelivery: true,
        alarmLevel: plan.level,
        alarmContent: plan.message,
        content: plan.message,
        title: '告警通知',
      },
    })
    if (sent === 0) {
      return { ok: false, externalId: null, error: `用户 ${userId} 当前未连接告警 WebSocket` }
    }
    return { ok: true, externalId: `ws:${plan.eventId}:${userId}`, error: null }
  }

  /**
   * 发送记录写入是「旁路观测」，不是投递链路的一环。
   *
   * 邮件/短信一旦被 SMTP/网关接受就已经送达；此时若写日志抛异常（字段类型、
   * 长度、磁盘、临时锁），绝不能让它冒泡到 `send()` 的兜底 catch —— 那会返回
   * `{ok:false}`，把一条已经送达的通知标成 FAILED，后期接上重试时还会重复投递。
   * 日志缺失本身可在「邮件记录 / 短信记录」菜单里直接看出来，足够定位。
   */
  private async safeWriteLog(write: () => Promise<void>): Promise<void> {
    try {
      await write()
    } catch {
      // 故意吞掉：投递结论只由 SMTP/网关应答决定。
    }
  }

  private async writeMailLog(entry: {
    readonly recipient: string
    readonly title: string
    readonly content: string
    readonly accountId: string | null
    readonly fromMail: string | null
    readonly templateId: string | null
    readonly ok: boolean
    readonly messageId: string | null
    readonly exception: string | null
  }): Promise<void> {
    const d = this.dialect
    const b = d.bindings()
    const values = [
      b.add(legacyIdGenerator.next()),          // id
      d.nowExpr(),                              // create_time / update_time 用库侧时间
      d.nowExpr(),
      b.add(null), b.add(null),                 // updater / creator
      b.add(null), b.add(ADMIN_USER_TYPE),     // user_id / user_type
      // PG 上这四列是 jsonb：JS 字符串必须显式 ::jsonb，否则 42804。
      jsonSlot(d, b.add(JSON.stringify([entry.recipient]))), // to_mails
      jsonSlot(d, b.add('[]')),                 // cc_mails
      jsonSlot(d, b.add('[]')),                 // bcc_mails
      b.add(entry.accountId), b.add(clip(entry.fromMail)),
      b.add(entry.templateId),
      b.add(entry.ok ? SEND_SUCCESS : SEND_FAILURE),
      d.nowExpr(),                              // send_time
      b.add(clip(entry.messageId)), b.add(clip(entry.exception)),
      b.add(clip(entry.content)), jsonSlot(d, b.add('{}')), b.add(clip(entry.title)),
    ]
    namedResultOf(await this.db.client().rawSql(
      d.sql(`INSERT INTO system_mail_log(id,create_time,update_time,updater,creator,`
        + `user_id,user_type,to_mails,cc_mails,bcc_mails,account_id,from_mail,template_id,`
        + `send_status,send_time,send_message_id,send_exception,content,params,title) `
        + `VALUES (${values.join(',')})`),
      b.bindings,
    ))
  }

  private async writeSmsLog(entry: {
    readonly recipient: string
    readonly userId: string | null
    readonly content: string
    readonly templateCode: string | null
    readonly templateId: string | null
    readonly templateType: number | null
    readonly templateParams: Readonly<Record<string, string>>
    readonly apiTemplateId: string | null
    readonly channelId: string | null
    readonly channelCode: string | null
    readonly gateway: SmsGatewayResult
  }): Promise<void> {
    const d = this.dialect
    const b = d.bindings()
    const ok = entry.gateway.ok
    const values = [
      b.add(legacyIdGenerator.next()),
      d.nowExpr(), d.nowExpr(),
      b.add(null), b.add(null),
      b.add(entry.channelId), b.add(clip(entry.channelCode)),
      b.add(entry.templateId), b.add(clip(entry.templateCode)), b.add(entry.templateType),
      // template_content / template_params / api_send_* 在 PG 上分别是 VARCHAR(255) / JSONB。
      b.add(clip(entry.content)),
      jsonSlot(d, b.add(JSON.stringify(entry.templateParams))),
      b.add(clip(entry.apiTemplateId)),
      b.add(entry.recipient), b.add(entry.userId), b.add(ADMIN_USER_TYPE),
      b.add(ok ? SEND_SUCCESS : SEND_FAILURE), d.nowExpr(),
      b.add(clip(entry.gateway.apiSendCode)), b.add(clip(entry.gateway.apiSendMsg)),
      b.add(`notify-${legacyIdGenerator.next()}`), b.add(null),
      b.add(SMS_RECEIVE_STATUS_INIT),
    ]
    namedResultOf(await this.db.client().rawSql(
      d.sql(`INSERT INTO system_sms_log(id,create_time,update_time,updater,creator,`
        + `channel_id,channel_code,template_id,template_code,template_type,`
        + `template_content,template_params,api_template_id,mobile,user_id,user_type,`
        + `send_status,send_time,api_send_code,api_send_msg,api_request_id,api_serial_no,`
        + `receive_status) VALUES (${values.join(',')})`),
      b.bindings,
    ))
  }
}
