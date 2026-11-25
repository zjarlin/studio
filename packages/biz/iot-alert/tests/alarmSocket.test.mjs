import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALARM_LEVEL_OPTIONS,
  alarmLevelLabel,
  alarmLevelTagType,
  alarmNotificationText,
  alarmNotificationType,
  alarmSocketUrl,
  parseAlarmFrame,
  subscribeFrame
} from '../frontend/views/iot/alert/alarm/alarmSocket.mjs'

test('WebSocket 地址按管理端前缀拼接并换成 ws 协议', () => {
  assert.equal(
    alarmSocketUrl('/iot-platform/admin-api', 'abc', 'https://iot.example.com'),
    'wss://iot.example.com/iot-platform/admin-api/iot/alarm-ws?token=abc'
  )
  assert.equal(
    alarmSocketUrl('/admin-api/', 'abc', 'http://127.0.0.1:1234'),
    'ws://127.0.0.1:1234/admin-api/iot/alarm-ws?token=abc'
  )
})

test('订阅帧沿用天津现场的 type/content 双端编码', () => {
  assert.deepEqual(JSON.parse(subscribeFrame(true)), {
    type: 'iot.fault-alarm.subscribe',
    content: JSON.stringify({ subscribed: true })
  })
  assert.deepEqual(JSON.parse(subscribeFrame(false)), {
    type: 'iot.fault-alarm.subscribe',
    content: JSON.stringify({ subscribed: false })
  })
})

const event = (type, payload) =>
  JSON.stringify({ type: 'app-event', content: JSON.stringify({ topic: 'iot.fault-alarm', type, payload }) })

test('解析创建告警帧', () => {
  const frame = parseAlarmFrame(event('iot.fault-alarm.created', { id: 1, alarmLevel: '5' }))
  assert.equal(frame.kind, 'alarm')
  assert.equal(frame.type, 'iot.fault-alarm.created')
  assert.equal(frame.payload.id, 1)
})

test('解析订阅成功帧但忽略心跳与其它主题', () => {
  assert.deepEqual(parseAlarmFrame(event('iot.fault-alarm.subscribed', { subscribed: true })), {
    kind: 'subscribed',
    subscribed: true
  })
  assert.equal(parseAlarmFrame('pong'), null)
  assert.equal(parseAlarmFrame(''), null)
  assert.equal(parseAlarmFrame('{bad json'), null)
  assert.equal(parseAlarmFrame(JSON.stringify({ type: 'app-event', content: JSON.stringify({ topic: 'notify.message', type: 'x' }) })), null)
})

test('告警级别展示中文，未知级别原样返回', () => {
  assert.equal(alarmLevelLabel('1'), '提示')
  assert.equal(alarmLevelLabel(3), '警告')
  assert.equal(alarmLevelLabel('5'), '错误')
  assert.equal(alarmLevelLabel('ERROR'), '错误')
  assert.equal(alarmLevelLabel('HIHI'), '高高限')
  // 画面位号的告警等级来自租户资产，可能是 WARN / ALARM / CRITICAL。
  assert.equal(alarmLevelLabel('CRITICAL'), '严重')
  assert.equal(alarmLevelLabel('CUSTOM'), 'CUSTOM')
  assert.equal(alarmLevelLabel(undefined), '告警')
})

test('通知类型按级别与恢复状态取色', () => {
  assert.equal(alarmNotificationType('iot.fault-alarm.created', '5'), 'error')
  assert.equal(alarmNotificationType('iot.fault-alarm.created', '3'), 'warning')
  assert.equal(alarmNotificationType('iot.fault-alarm.created', '1'), 'info')
  assert.equal(alarmNotificationType('iot.fault-alarm.recovered', '5'), 'success')
})

test('通知标题区分新建、升级与恢复', () => {
  assert.deepEqual(
    alarmNotificationText({ type: 'iot.fault-alarm.created', payload: { alarmLevel: '5', alarmContent: '泵出口压力过高' } }),
    { title: '新告警 · 错误', message: '泵出口压力过高' }
  )
  assert.equal(
    alarmNotificationText({ type: 'iot.fault-alarm.recovered', payload: { alarmLevel: '3' } }).title,
    '告警已恢复 · 警告'
  )
  assert.deepEqual(
    alarmNotificationText({ type: 'iot.fault-alarm.created', payload: { ruleName: '压力规则', metricValue: '1.8MPa' } }),
    { title: '新告警 · 告警', message: '压力规则：1.8MPa' }
  )
})

test('告警级别选项覆盖三套值域且都有中文', () => {
  const labels = Object.fromEntries(ALARM_LEVEL_OPTIONS.map((item) => [item.value, item.label]))
  assert.equal(labels['1'], '提示')
  assert.equal(labels['3'], '警告')
  assert.equal(labels['5'], '错误')
  assert.equal(labels.SERIOUS, '严重')
  assert.equal(labels.NORMAL, '一般')
  assert.equal(labels.HIHI, '高高限')
  assert.equal(labels.ALARM, '告警')
  for (const item of ALARM_LEVEL_OPTIONS) {
    assert.match(item.label, /[\u4e00-\u9fa5]/, `${item.value} 应为中文标签`)
  }
})

test('告警级别标签颜色按严重度分级', () => {
  assert.equal(alarmLevelTagType('5'), 'danger')
  assert.equal(alarmLevelTagType('SERIOUS'), 'danger')
  assert.equal(alarmLevelTagType('CRITICAL'), 'danger')
  assert.equal(alarmLevelTagType('3'), 'warning')
  assert.equal(alarmLevelTagType('HI'), 'warning')
  assert.equal(alarmLevelTagType('LO'), 'primary')
  assert.equal(alarmLevelTagType('1'), 'info')
  assert.equal(alarmLevelTagType(undefined), 'info')
})
