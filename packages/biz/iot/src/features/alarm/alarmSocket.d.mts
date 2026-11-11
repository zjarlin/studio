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
}

export type AlarmFrame =
  | { kind: 'alarm'; type: string; payload: AlarmEventPayload }
  | { kind: 'subscribed'; subscribed: boolean }

export function alarmSocketUrl(apiBase: string, token?: string, origin?: string): string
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
