/**
 * 短信网关：按 `system_sms_channel.code` 分发，零外部依赖（内置 fetch + node:crypto）。
 *
 * 内置三条路：
 *   - `ALIYUN`：阿里云 Dysmsapi 的 RPC 签名（HMAC-SHA1）+ SendSms；
 *   - `DEBUG_DING_TALK`：钉钉群机器人 webhook（调试用，能把内容真的推到群里）；
 *   - 其余 code（含 TENCENT / HUAWEI / QINIU 与自定义值）：通用 HTTP 网关，
 *     把消息 POST 到 `callback_url` 并带 HMAC-SHA256 签名头。这样现场自建的
 *     短信中台只要实现这一个约定就能接上，不必改代码。
 *
 * 「未配置渠道 / 未配置发送地址 / 网关返回失败」一律回 `ok:false` 与具体原因，
 * 由调用方写进 `system_sms_log.api_send_msg` 与投递回执，绝不假 SENT。
 */
import { createHmac } from 'node:crypto'

export interface SmsChannelConfig {
  readonly id: string
  readonly code: string
  readonly signature: string
  readonly apiKey: string | null
  readonly apiSecret: string | null
  readonly callbackUrl: string | null
}

export interface SmsPayload {
  readonly mobile: string
  readonly content: string
  readonly apiTemplateId: string | null
  readonly templateCode: string | null
  readonly templateParams: Readonly<Record<string, unknown>>
}

export interface SmsGatewayResult {
  readonly ok: boolean
  readonly externalId: string | null
  readonly apiSendCode: string
  readonly apiSendMsg: string
}

const REQUEST_TIMEOUT_MS = 10_000

function httpUrl(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim()
  return /^https?:\/\//i.test(trimmed) ? trimmed : null
}

/**
 * `system_sms_log.api_send_msg` 在 PG 上是 VARCHAR(255)，把网关原始应答整段写进去
 * 会报 22001（value too long）。这里从源头截到 240，与 `writeSmsLog` 的 clip 同口径。
 */
function shortText(text: string): string {
  const max = 240
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

async function post(url: string, body: string, headers: Readonly<Record<string, string>>): Promise<Response> {
  return await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=UTF-8', ...headers },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
}

/** 通用 HTTP 网关：现场自建中台按此约定实现一个 POST 端点即可接入。 */
async function sendGeneric(channel: SmsChannelConfig, payload: SmsPayload): Promise<SmsGatewayResult> {
  const url = httpUrl(channel.callbackUrl)
  if (url === null) {
    return {
      ok: false,
      externalId: null,
      apiSendCode: 'NO_ENDPOINT',
      apiSendMsg: `渠道 ${channel.code} 未配置 HTTP 发送地址（callback_url），请在「短信渠道」里填写`,
    }
  }
  const body = JSON.stringify({
    mobile: payload.mobile,
    content: payload.content,
    signature: channel.signature,
    templateCode: payload.templateCode,
    apiTemplateId: payload.apiTemplateId,
    templateParams: payload.templateParams,
  })
  const timestamp = String(Date.now())
  const headers: Record<string, string> = { 'X-Sms-Channel': channel.code, 'X-Sms-Timestamp': timestamp }
  if (channel.apiKey !== null && channel.apiKey !== '') headers['X-Sms-Access-Key'] = channel.apiKey
  if (channel.apiSecret !== null && channel.apiSecret !== '') {
    headers['X-Sms-Signature'] = createHmac('sha256', channel.apiSecret)
      .update(`${timestamp}\n${body}`)
      .digest('hex')
  }
  const response = await post(url, body, headers)
  const text = await response.text()
  if (!response.ok) {
    return { ok: false, externalId: null, apiSendCode: `HTTP_${response.status}`, apiSendMsg: shortText(text) }
  }
  let externalId: string | null = null
  let code = 'OK'
  let msg = shortText(text)
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object') {
      const row = parsed as Record<string, unknown>
      if (typeof row.code === 'string' && row.code !== '' && row.code !== 'OK' && row.code !== '0') {
        return { ok: false, externalId: null, apiSendCode: row.code, apiSendMsg: String(row.message ?? row.msg ?? msg) }
      }
      const id = row.bizId ?? row.messageId ?? row.requestId ?? row.id
      if (id !== undefined && id !== null) externalId = String(id)
      if (typeof row.code === 'string') code = row.code
      if (typeof row.message === 'string') msg = row.message
    }
  } catch {
    // 非 JSON 响应也算成功（很多自建网关只回 200 + 纯文本）
  }
  return { ok: true, externalId, apiSendCode: code, apiSendMsg: msg }
}

/** 钉钉群机器人：调试渠道，用 api_secret 加签，callback_url 当 webhook。 */
async function sendDingTalk(channel: SmsChannelConfig, payload: SmsPayload): Promise<SmsGatewayResult> {
  const webhook = httpUrl(channel.callbackUrl) ?? httpUrl(channel.apiKey)
  if (webhook === null) {
    return {
      ok: false,
      externalId: null,
      apiSendCode: 'NO_WEBHOOK',
      apiSendMsg: '调试(钉钉)渠道未配置 webhook：请在 callback_url 填钉钉机器人地址',
    }
  }
  let url = webhook
  if (channel.apiSecret !== null && channel.apiSecret !== '') {
    const timestamp = String(Date.now())
    const sign = createHmac('sha256', channel.apiSecret)
      .update(`${timestamp}\n${channel.apiSecret}`)
      .digest('base64')
    url += `${webhook.includes('?') ? '&' : '?'}timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`
  }
  const body = JSON.stringify({
    msgtype: 'text',
    text: { content: `【${channel.signature}】${payload.content}` },
  })
  const response = await post(url, body, {})
  const text = await response.text()
  let code = 'OK'
  let msg = text
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    code = String(parsed.errcode ?? 'OK')
    msg = String(parsed.errmsg ?? text)
  } catch {
    // ignore
  }
  const ok = response.ok && (code === 'OK' || code === '0')
  return { ok, externalId: ok ? `ding:${Date.now()}` : null, apiSendCode: code, apiSendMsg: shortText(msg) }
}

/** 阿里云 RPC 签名：percentEncode 必须把 `+`→`%20`、`*`→`%2A`、`%7E`→`~`。 */
function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~')
}

async function sendAliyun(channel: SmsChannelConfig, payload: SmsPayload): Promise<SmsGatewayResult> {
  if (channel.apiKey === null || channel.apiKey === '' || channel.apiSecret === null || channel.apiSecret === '') {
    return {
      ok: false,
      externalId: null,
      apiSendCode: 'NO_CREDENTIAL',
      apiSendMsg: '阿里云渠道未配置 api_key / api_secret',
    }
  }
  const templateCode = payload.apiTemplateId ?? payload.templateCode
  if (templateCode === null || templateCode === '') {
    return {
      ok: false,
      externalId: null,
      apiSendCode: 'NO_TEMPLATE',
      apiSendMsg: '阿里云渠道需要在短信模板里填「服务商模板编号」(api_template_id)',
    }
  }
  const params: Record<string, string> = {
    AccessKeyId: channel.apiKey,
    Action: 'SendSms',
    Format: 'JSON',
    PhoneNumbers: payload.mobile,
    RegionId: 'cn-hangzhou',
    SignName: channel.signature,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    SignatureVersion: '1.0',
    TemplateCode: templateCode,
    TemplateParam: JSON.stringify(payload.templateParams),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2017-05-25',
  }
  const canonical = Object.keys(params).sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key] ?? '')}`)
    .join('&')
  const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonical)}`
  const signature = createHmac('sha1', `${channel.apiSecret}&`).update(stringToSign).digest('base64')
  const body = `${canonical}&Signature=${percentEncode(signature)}`
  const response = await fetch('https://dysmsapi.aliyuncs.com/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const text = await response.text()
  let code = response.ok ? 'OK' : `HTTP_${response.status}`
  let msg = text
  let bizId: string | null = null
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    code = String(parsed.Code ?? code)
    msg = String(parsed.Message ?? text)
    if (parsed.BizId !== undefined && parsed.BizId !== null) bizId = String(parsed.BizId)
  } catch {
    // ignore
  }
  const ok = response.ok && code === 'OK'
  return { ok, externalId: ok ? bizId : null, apiSendCode: code, apiSendMsg: shortText(msg) }
}

/** 分发入口；任何异常都转成一条带原因的失败结果，不让派发器吃到未捕获异常。 */
export async function sendSmsViaGateway(
  channel: SmsChannelConfig,
  payload: SmsPayload,
): Promise<SmsGatewayResult> {
  try {
    if (channel.code === 'DEBUG_DING_TALK') return await sendDingTalk(channel, payload)
    if (channel.code === 'ALIYUN') return await sendAliyun(channel, payload)
    return await sendGeneric(channel, payload)
  } catch (error) {
    return {
      ok: false,
      externalId: null,
      apiSendCode: 'GATEWAY_ERROR',
      apiSendMsg: shortText(error instanceof Error ? error.message : String(error)),
    }
  }
}
