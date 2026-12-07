/** alarmSocket.mjs 的类型声明：宿主只从这里消费告警通道协议。 */

export const ALARM_TOPIC: string
export const ALARM_SUBSCRIBE_TYPE: string
export const ALARM_CREATED: string
export const ALARM_UPDATED: string
export const ALARM_RECOVERED: string

export interface AlarmEventPayload {
  id?: number | string
  tenantId?: number | string | null
  alarmLevel?: string | number | null
  alarmStatus?: string
  alarmType?: string
  triggerSource?: string
  ruleCode?: string
  ruleName?: string
  deviceId?: number | string | null
  metricCode?: string
  metricName?: string
  metricValue?: string
  thresholdValue?: string
  alarmContent?: string
  alarmTime?: string
  processStatus?: string
  /**
   * `channel=4` 的定向通知投递标记：由 `runtime-notify-channel-sender` 的 WebSocket 通道写入，
   * 前端据此把这条与全局告警广播区分开（不推进重连游标、正文用模板渲染结果）。
   */
  notifyDelivery?: boolean
  /** 定向通知的标题（同 `channel=4` 投递，缺省时前端回落成「告警通知」）。 */
  title?: string
  /** 定向通知的正文（与 `alarmContent` 同值，保留两种取值口径）。 */
  content?: string
  /** 通道编号：`4` = 站内 WebSocket 定向投递。 */
  channel?: number | string
  /** 告警级别别名（后端定向投递同时写 `level` 与 `alarmLevel`）。 */
  level?: string | number | null
  /** 事件编号（定向投递用它防止与全局广播游标互相污染）。 */
  eventId?: string
}

export type AlarmFrame =
  | { kind: 'alarm'; type: string; payload: AlarmEventPayload; eventId: string }
  | { kind: 'subscribed'; subscribed: boolean }

export function alarmSocketUrl(
  apiBase: string,
  token?: string,
  origin?: string,
  lastEventId?: string | number | null
): string
/** 告警游标按租户 + 用户隔离。 */
export function alarmCursorKey(tenantId?: string | number | null, userId?: string | number | null): string
/** 从事件体提取游标：eventId → id → 类型+告警 id+时间兜底。 */
export function alarmEventId(event: { type?: string; payload?: Record<string, unknown> }, now?: number): string
/** 新游标是否晚于已读游标；非数字游标按不重复处理。 */
export function isFreshEvent(eventId?: string | number | null, cursor?: string | number | null): boolean
export function subscribeFrame(subscribed?: boolean): string
export function parseAlarmFrame(text: string): AlarmFrame | null
export function alarmLevelLabel(level: string | number | null | undefined): string
export const ALARM_LEVEL_OPTIONS: Array<{ value: string; label: string }>
export function alarmLevelTagType(level: string | number | null | undefined): 'danger' | 'warning' | 'info' | 'primary'
export function alarmNotificationType(type: string, level?: string | number | null): 'success' | 'warning' | 'info' | 'error'
export function alarmNotificationText(event: { type: string; payload?: AlarmEventPayload }): {
  title: string
  message: string
}
