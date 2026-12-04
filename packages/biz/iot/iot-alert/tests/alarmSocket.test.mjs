import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALARM_LEVEL_OPTIONS,
  alarmCursorKey,
  alarmEventId,
  alarmLevelLabel,
  alarmLevelTagType,
  alarmNotificationText,
  alarmNotificationType,
  alarmSocketUrl,
  isFreshEvent,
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

test('告警级别展示统一到 1/3/5 口径，未知级别原样返回', () => {
  assert.equal(alarmLevelLabel('1'), '提示 INFO')
  assert.equal(alarmLevelLabel(3), '警告 WARN')
  assert.equal(alarmLevelLabel('5'), '错误 ERROR')
  assert.equal(alarmLevelLabel('ERROR'), '错误 ERROR')
  // 历史规则级别与画面位号状态映射到同一套文案
  assert.equal(alarmLevelLabel('NORMAL'), '提示 INFO')
  assert.equal(alarmLevelLabel('HIHI'), '错误 ERROR')
  assert.equal(alarmLevelLabel('CRITICAL'), '错误 ERROR')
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
    { title: '新告警 · 错误 ERROR', message: '泵出口压力过高' }
  )
  assert.equal(
    alarmNotificationText({ type: 'iot.fault-alarm.recovered', payload: { alarmLevel: '3' } }).title,
    '告警已恢复 · 警告 WARN'
  )
  assert.deepEqual(
    alarmNotificationText({ type: 'iot.fault-alarm.created', payload: { ruleName: '压力规则', metricValue: '1.8MPa' } }),
    { title: '新告警 · 告警', message: '压力规则：1.8MPa' }
  )
})

test('告警级别选项只有 1/3/5 且与通知策略同文案', () => {
  assert.deepEqual(
    ALARM_LEVEL_OPTIONS.map((item) => item.value),
    ['1', '3', '5']
  )
  const labels = Object.fromEntries(ALARM_LEVEL_OPTIONS.map((item) => [item.value, item.label]))
  assert.equal(labels['1'], '提示 INFO')
  assert.equal(labels['3'], '警告 WARN')
  assert.equal(labels['5'], '错误 ERROR')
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
  assert.equal(alarmLevelTagType('LO'), 'warning')
  assert.equal(alarmLevelTagType('LOLO'), 'danger')
  assert.equal(alarmLevelTagType('1'), 'info')
  assert.equal(alarmLevelTagType(undefined), 'info')
})

test('WebSocket 重连可带事件游标', () => {
  const url = alarmSocketUrl('/admin-api', 'abc', 'https://iot.example.com', '42')
  assert.equal(
    url,
    'wss://iot.example.com/admin-api/iot/alarm-ws?token=abc&lastEventId=42'
  )
  assert.equal(
    alarmSocketUrl('/admin-api', 'abc', 'https://iot.example.com'),
    'wss://iot.example.com/admin-api/iot/alarm-ws?token=abc'
  )
})

test('游标按租户与用户隔离', () => {
  assert.equal(alarmCursorKey('t1', 'u1'), 'iot-alert:alarm-cursor:t1:u1')
  assert.notEqual(alarmCursorKey('t1', 'u1'), alarmCursorKey('t2', 'u1'))
  assert.notEqual(alarmCursorKey('t1', 'u1'), alarmCursorKey('t1', 'u2'))
})

test('事件游标优先 payload.eventId，其次 id，最后稳定兜底', () => {
  assert.equal(alarmEventId({ payload: { eventId: 7, id: 3 } }), '7')
  assert.equal(alarmEventId({ payload: { id: 3 } }), '3')
  // 兜底不能带时间戳：否则刷新重连时每次解析都是新 id，去重失效且污染持久游标。
  assert.equal(
    alarmEventId({ type: 'iot.fault-alarm.created', payload: { alarmId: 9 } }),
    'iot.fault-alarm.created:9:'
  )
  // 同一告警同一状态反复解析必须得到同一个 id（手动确认/处理帧不写 outbox）。
  assert.equal(
    alarmEventId({ type: 'iot.fault-alarm.updated', payload: { alarmId: 9, alarmStatus: 'ACKNOWLEDGED' } }),
    alarmEventId({ type: 'iot.fault-alarm.updated', payload: { alarmId: 9, alarmStatus: 'ACKNOWLEDGED' } })
  )
  assert.notEqual(
    alarmEventId({ type: 'iot.fault-alarm.updated', payload: { alarmId: 9, alarmStatus: 'ACKNOWLEDGED' } }),
    alarmEventId({ type: 'iot.fault-alarm.updated', payload: { alarmId: 9, alarmStatus: 'RECOVERED' } })
  )
})

test('数字游标严格递增，非数字游标不重复弹窗', () => {
  assert.equal(isFreshEvent('8', '7'), true)
  assert.equal(isFreshEvent('7', '7'), false)
  assert.equal(isFreshEvent('6', '7'), false)
  assert.equal(isFreshEvent('abc', 'abc'), false)
  assert.equal(isFreshEvent('def', 'abc'), true)
  assert.equal(isFreshEvent('abc', undefined), true)
})

test('解析后的告警帧带事件游标', () => {
  const frame = parseAlarmFrame(event('iot.fault-alarm.created', { id: 11, alarmLevel: '5' }))
  assert.equal(frame.eventId, '11')
})

test('刷新重连：回放的旧事件游标不大于本地游标时不重复弹窗', () => {
  // 实时帧与回放帧都带 outbox 自增 id；刷新后本地游标停在已看过的最大 id。
  const cursor = '502'
  const replayedOld = parseAlarmFrame(event('iot.fault-alarm.created', { eventId: '500', alarmId: 9 }))
  const replayedSeen = parseAlarmFrame(event('iot.fault-alarm.recovered', { eventId: '502', alarmId: 9 }))
  const replayedNew = parseAlarmFrame(event('iot.fault-alarm.created', { eventId: '503', alarmId: 10 }))
  assert.equal(isFreshEvent(replayedOld.eventId, cursor), false)
  assert.equal(isFreshEvent(replayedSeen.eventId, cursor), false)
  assert.equal(isFreshEvent(replayedNew.eventId, cursor), true)
})

test('回放帧的 eventId 来自 outbox 自增 id，不是时间戳兜底', () => {
  const frame = parseAlarmFrame(event('iot.fault-alarm.created', { eventId: '617', alarmId: 9 }))
  assert.equal(frame.eventId, '617')
  assert.match(frame.eventId, /^\d+$/)
})

test('通知策略定向帧可被解析，且 eventId 非数字（调用方必须跳过游标写入）', () => {
  // channel=4 的帧沿用告警事件 type，才能复用同一个弹窗入口；靠 notifyDelivery
  // 与全局广播区分。eventId 带 `:notify:<userId>`，不能作为 lastEventId 传给 outbox。
  const frame = parseAlarmFrame(event('iot.fault-alarm.created', {
    eventId: 'evt-9:notify:1',
    level: 5,
    channel: 4,
    notifyDelivery: true,
    alarmLevel: 5,
    alarmContent: '模板渲染后的正文',
    title: '告警通知'
  }))
  assert.equal(frame.kind, 'alarm')
  assert.equal(frame.type, 'iot.fault-alarm.created')
  assert.equal(frame.payload.notifyDelivery, true)
  assert.equal(frame.payload.alarmContent, '模板渲染后的正文')
  assert.equal(frame.eventId, 'evt-9:notify:1')
  assert.doesNotMatch(frame.eventId, /^\d+$/)
  // 普通告警帧不带这个标记：前端据此决定要不要推进游标。
  assert.equal(parseAlarmFrame(event('iot.fault-alarm.created', { id: 11 })).payload.notifyDelivery, undefined)
})
