/**
 * MQTT 连接串解析：翻译 Kotlin `protocol-mqtt/BrokerSettings.kt`。
 *
 * 连接串形如 `mqtt:tcp://127.0.0.1:1883?protocol-version=3.1.1&qos=1&max-age-ms=10000&ack-timeout-ms=5000`，
 * scheme 只接受 tcp/ssl。参数白名单以 Kotlin 的 BrokerSettings 为基础，另增
 * `protocol-version` 用于选择线协议版本。未知参数必须报错，不能静默忽略——
 * 否则连接页填错一个字母，现场会一直读到空数据。
 */
import type { DeviceConnectionLike } from '@zjarlin/device-client-ts/shared'

export interface BrokerSettings {
  /** `mqtt://host:port` 或 `mqtts://host:port`，交给 mqtt.js 直接连接。 */
  readonly broker: string
  /** mqtt.js 的协议版本：4=MQTT 3.1.1，5=MQTT 5.0。 */
  readonly protocolVersion: 4 | 5
  readonly qos: 0 | 1 | 2
  /** 超过这个时长没有新报文就标 STALE。 */
  readonly maxAgeMillis: number
  readonly keepAliveSeconds: number
  readonly username?: string
  readonly password?: string
  readonly connectTimeoutMs: number
  /** 写回执等待上限；0 表示配置回执但不等待（发布成功即返回 OK）。 */
  readonly ackTimeoutMs: number
  readonly clientId: string
}

const ALLOWED_OPTIONS = new Set([
  'protocol-version', 'username', 'password', 'qos', 'max-age-ms', 'keep-alive', 'ack-timeout-ms',
])

function integerOption(
  values: URLSearchParams,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = values.get(name)
  if (raw === null || raw.trim() === '') return fallback
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`MQTT 连接参数 ${name} 必须在 ${min} 至 ${max}：${raw}`)
  }
  return parsed
}

/** 界面写协议版本号；mqtt.js 只认数字，缺失时沿用 Kotlin 时代的 3.1.1。 */
function protocolVersionOf(values: URLSearchParams): 4 | 5 {
  const raw = values.get('protocol-version')
  if (raw === null || raw.trim() === '') return 4
  const version = raw.trim()
  if (version === '3.1.1') return 4
  if (version === '5.0') return 5
  throw new Error(`MQTT 协议版本只支持 3.1.1 或 5.0：${raw}`)
}

/** 校验连接串并返回 mqtt.js 可直接消费的设置；不合法时抛错。 */
export function parseBrokerSettings(connection: DeviceConnectionLike): BrokerSettings {
  const raw = connection.connectionString.trim()
  const driverKey = (connection.driverId || connection.protocolCode || '').trim().toLowerCase()
  if (driverKey !== '' && driverKey !== 'mqtt') {
    throw new Error(`驱动与 MQTT 连接不匹配：${driverKey}`)
  }
  const match = /^mqtt:(tcp|ssl):\/\//i.exec(raw)
  if (match === null) {
    throw new Error(`MQTT 连接串必须使用 mqtt:tcp:// 或 mqtt:ssl://：${raw}`)
  }
  const scheme = (match[1] ?? '').toLowerCase()
  let url: URL
  try {
    url = new URL(raw.slice(raw.indexOf(':') + 1))
  } catch {
    throw new Error(`MQTT 连接串不是合法的 URL：${raw}`)
  }
  if (url.username !== '' || url.password !== '' || url.hash !== '') {
    throw new Error('MQTT 用户名/密码请写在连接参数里，不要放进 URL')
  }
  if (url.pathname !== '' && url.pathname !== '/') {
    throw new Error(`MQTT 连接串不接受路径：${url.pathname}`)
  }
  for (const name of url.searchParams.keys()) {
    if (!ALLOWED_OPTIONS.has(name)) throw new Error(`未知 MQTT 连接参数：${name}`)
  }
  const port = url.port === ''
    ? (scheme === 'ssl' ? 8883 : 1883)
    : Number(url.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`MQTT 端口不合法：${url.port}`)
  }
  const qos = integerOption(url.searchParams, 'qos', 1, 0, 2)
  const maxAgeMillis = integerOption(url.searchParams, 'max-age-ms', 10_000, 500, 86_400_000)
  const keepAliveSeconds = integerOption(url.searchParams, 'keep-alive', 10, 1, 65_535)
  const ackTimeoutMs = integerOption(url.searchParams, 'ack-timeout-ms', 5_000, 0, 30_000)
  const timeoutMs = connection.timeoutMillis > 0 ? connection.timeoutMillis : 3_000
  const username = url.searchParams.get('username') ?? undefined
  const password = url.searchParams.get('password') ?? undefined
  return {
    broker: `${scheme === 'ssl' ? 'mqtts' : 'mqtt'}://${url.hostname}:${port}`,
    protocolVersion: protocolVersionOf(url.searchParams),
    qos: qos as 0 | 1 | 2,
    maxAgeMillis,
    keepAliveSeconds,
    ...(username === undefined || username === '' ? {} : { username }),
    ...(password === undefined || password === '' ? {} : { password }),
    connectTimeoutMs: timeoutMs,
    ackTimeoutMs,
    clientId: `device-${crypto.randomUUID()}`,
  }
}
