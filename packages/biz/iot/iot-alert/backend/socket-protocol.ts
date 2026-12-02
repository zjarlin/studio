/**
 * 告警 WebSocket 的服务端协议常量。
 *
 * 与 `frontend/views/iot/alert/alarm/alarmSocket.mjs:5-9` 逐字一致。
 * 不 import 前端 `.mjs`：后端不应依赖页面资源；两份常量由同一份契约文档约束，
 * 改一处必须同步另一处（前端有 node:test 守帧格式）。
 */
export const ALARM_TOPIC = 'iot.fault-alarm'
export const ALARM_SUBSCRIBE_TYPE = 'iot.fault-alarm.subscribe'
export const ALARM_CREATED = 'iot.fault-alarm.created'
export const ALARM_UPDATED = 'iot.fault-alarm.updated'
export const ALARM_RECOVERED = 'iot.fault-alarm.recovered'
