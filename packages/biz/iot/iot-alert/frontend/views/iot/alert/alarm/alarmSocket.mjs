// 告警 WebSocket 的纯函数部分：地址拼接、帧解析、提醒文案。
// 全部无副作用，方便 node:test 直接验证，也让宿主组件只负责连接与展示。

/** 告警事件主题与类型；与后端 IotAlarmEvent / EnumAppWebSocketEvent 保持一致。 */
export const ALARM_TOPIC = 'iot.fault-alarm'
export const ALARM_SUBSCRIBE_TYPE = 'iot.fault-alarm.subscribe'
export const ALARM_CREATED = 'iot.fault-alarm.created'
export const ALARM_UPDATED = 'iot.fault-alarm.updated'
export const ALARM_RECOVERED = 'iot.fault-alarm.recovered'

/**
 * 拼接告警 WebSocket 地址。
 *
 * @param {string} apiBase 形如 `/iot-platform/admin-api` 的管理端前缀
 * @param {string} token   访问令牌（WebSocket 构造函数无法设置请求头，只能走查询参数）
 * @param {string} [origin] 形如 `https://host` 或 `http://127.0.0.1:1234`；缺省取当前页面
 * @param {string} [lastEventId] 已收到的最后一个事件游标；后端支持事件补发时才有意义
 * @returns {string} `wss://host/.../iot/alarm-ws?token=...`（桌面直接传 ws:// 完整前缀也可以）
 */
export function alarmSocketUrl(apiBase, token, origin, lastEventId) {
  const base = origin || (typeof location === 'undefined' ? '' : location.origin)
  const url = new URL(`${trimSlash(apiBase)}/iot/alarm-ws`, base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (token) url.searchParams.set('token', token)
  if (lastEventId !== undefined && lastEventId !== null && String(lastEventId) !== '') {
    url.searchParams.set('lastEventId', String(lastEventId))
  }
  return url.toString()
}

/** 告警游标按租户 + 用户隔离，避免切租户/切用户后沿用别人的已读位置。 */
export function alarmCursorKey(tenantId, userId) {
  return `iot-alert:alarm-cursor:${tenantId ?? ''}:${userId ?? ''}`
}

/**
 * 事件游标提取：优先业务事件 id（outbox 自增 id），其次记录 id，
 * 最后用「类型 + 告警 id + 状态」兜底。
 *
 * 兜底绝不能带时间戳：刷新时前端把兜底值写成 lastEventId 传给后端，后端只认
 * 纯数字游标，非数字会从头回放全部 outbox；而带时间戳的兜底每次解析都不同，
 * 去重完全失效。稳定兜底保证同一事件（即便没写 outbox 的手动确认/处理事件）
 * 在同一告警的同一状态下只弹一次。
 */
export function alarmEventId(event) {
  const payload = event?.payload ?? {}
  for (const key of ['eventId', 'id']) {
    const value = payload[key]
    if (value !== undefined && value !== null && String(value) !== '') return String(value)
  }
  const alarmId = payload.alarmId ?? payload.alarmCode ?? ''
  const status = payload.alarmStatus ?? payload.processStatus ?? ''
  return `${event?.type ?? ALARM_TOPIC}:${String(alarmId)}:${String(status)}`
}

/** 数字游标严格递增；非数字游标按不重复处理（后端稳定 eventId 落地前的保守策略）。 */
export function isFreshEvent(eventId, cursor) {
  if (eventId === undefined || eventId === null || String(eventId) === '') return true
  if (cursor === undefined || cursor === null || String(cursor) === '') return true
  const next = Number(eventId)
  const previous = Number(cursor)
  if (Number.isFinite(next) && Number.isFinite(previous)) return next > previous
  return String(eventId) !== String(cursor)
}

/** 订阅帧：服务端按 `{"type","content"}` 的字符串包裹格式解析。 */
export function subscribeFrame(subscribed = true) {
  return JSON.stringify({
    type: ALARM_SUBSCRIBE_TYPE,
    content: JSON.stringify({ subscribed })
  })
}

/**
 * 解析一帧服务端消息。
 *
 * 返回 `{ kind: 'alarm', type, payload }`、`{ kind: 'subscribed', subscribed }`，
 * 心跳 `pong`、非 app-event 帧和其它 topic 一律返回 null（调用方直接忽略）。
 */
export function parseAlarmFrame(text) {
  if (typeof text !== 'string' || text === 'pong' || text === '') return null
  let frame
  try {
    frame = JSON.parse(text)
  } catch {
    return null
  }
  if (!frame || frame.type !== 'app-event' || typeof frame.content !== 'string') return null
  let event
  try {
    event = JSON.parse(frame.content)
  } catch {
    return null
  }
  if (!event || event.topic !== ALARM_TOPIC) return null
  if (event.type === `${ALARM_TOPIC}.subscribed`) {
    return { kind: 'subscribed', subscribed: Boolean(event.payload?.subscribed) }
  }
  if (event.type === `${ALARM_TOPIC}.unsubscribed`) {
    return { kind: 'subscribed', subscribed: false }
  }
  if (![ALARM_CREATED, ALARM_UPDATED, ALARM_RECOVERED].includes(event.type)) return null
  return { kind: 'alarm', type: event.type, payload: event.payload ?? {}, eventId: alarmEventId(event) }
}

/**
 * 告警级别统一口径：`iot_alert_level` 字典的 1/3/5（提示 INFO / 警告 WARN / 错误 ERROR）。
 *
 * 历史数据里还可能有规则引擎的 NORMAL/WARN/ERROR/FATAL 与画面位号的 HI/HIHI/LO/LOLO/ALARM，
 * 这里统一映射成同一套文案；新写入统一为 1/3/5（见迁移 V20261202_100000__alarm_level_to_alert_level.sql）。
 */
const LEVEL_LABELS = {
  '1': '提示 INFO',
  '3': '警告 WARN',
  '5': '错误 ERROR',
  INFO: '提示 INFO',
  WARN: '警告 WARN',
  WARNING: '警告 WARN',
  ERROR: '错误 ERROR',
  NORMAL: '提示 INFO',
  SERIOUS: '错误 ERROR',
  CRITICAL: '错误 ERROR',
  FATAL: '错误 ERROR',
  ALARM: '警告 WARN',
  HI: '警告 WARN',
  HIHI: '错误 ERROR',
  LO: '警告 WARN',
  LOLO: '错误 ERROR'
}

export function alarmLevelLabel(level) {
  if (level === null || level === undefined || level === '') return '告警'
  return LEVEL_LABELS[String(level).toUpperCase()] ?? LEVEL_LABELS[String(level)] ?? String(level)
}

/** 告警级别筛选/展示选项：与通知策略、规则执行动作共用同一套值域与文案。 */
export const ALARM_LEVEL_OPTIONS = [
  { value: '1', label: '提示 INFO' },
  { value: '3', label: '警告 WARN' },
  { value: '5', label: '错误 ERROR' }
]

// 颜色按级别值判定，不用展示文案反推：`alarmLevelLabel` 对未知级别会兜底成「告警」，
// 若拿文案比较，空级别会被误判成真实告警而标红。历史值集合保留，兼容未迁移数据。
const DANGER_LEVELS = new Set(['5', 'ERROR', 'SERIOUS', 'CRITICAL', 'FATAL', 'HIHI', 'LOLO'])
const WARNING_LEVELS = new Set(['3', 'WARN', 'WARNING', 'ALARM', 'HI', 'LO'])

/** 告警级别对应的标签颜色，与 1/3/5 三级一致；未识别按 info 处理。 */
export function alarmLevelTagType(level) {
  const key = String(level ?? '').toUpperCase()
  if (DANGER_LEVELS.has(key)) return 'danger'
  if (WARNING_LEVELS.has(key)) return 'warning'
  return 'info'
}

/** Element Plus 通知类型：恢复走 success，其余按级别取色。 */
export function alarmNotificationType(type, level) {
  if (type === ALARM_RECOVERED) return 'success'
  const key = String(level ?? '').toUpperCase()
  if (DANGER_LEVELS.has(key)) return 'error'
  if (WARNING_LEVELS.has(key)) return 'warning'
  return 'info'
}

/** 通知标题与正文；正文优先用告警内容，缺内容时退化为来源说明。 */
export function alarmNotificationText(event) {
  const payload = event?.payload ?? {}
  const source = [payload.ruleName, payload.metricName].filter(Boolean).join(' / ')
  const level = alarmLevelLabel(payload.alarmLevel)
  const title =
    event?.type === ALARM_RECOVERED
      ? `告警已恢复 · ${level}`
      : event?.type === ALARM_UPDATED
        ? `告警级别变化 · ${level}`
        : `新告警 · ${level}`
  const message =
    payload.alarmContent || [source, payload.metricValue].filter(Boolean).join('：') || '收到一条告警'
  return { title, message }
}

function trimSlash(value) {
  return String(value || '').replace(/\/+$/, '')
}
