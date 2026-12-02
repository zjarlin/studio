/**
 * S4 告警 WebSocket 的服务端单元网（不依赖 Bun.serve / HTTP 装配）。
 *
 * 守三件事：
 * 1. 帧协议与前端 `alarmSocket.mjs` 的 parseAlarmFrame 对得上（app-event + topic + payload）；
 * 2. token 鉴权失败拒绝、订阅帧解析、ping/pong；
 * 3. 事件总线 emit → hub.broadcast 能把告警状态变化推给已订阅连接。
 */
import { describe, expect, test } from 'bun:test'
import { AlarmSocketHub, type AlarmSocketConnection } from '../backend/service/alarm-socket-hub.ts'
import {
  clearAlarmEventListeners,
  emitAlarmEvent,
  subscribeAlarmEvents,
} from '../backend/socket-event-bus.ts'
import { ALARM_SUBSCRIBE_TYPE, ALARM_TOPIC } from '../backend/socket-protocol.ts'

class FakeSocket implements AlarmSocketConnection {
  readonly readyState = 1
  readonly sent: string[] = []
  send(data: string): void { this.sent.push(data) }
  close(): void { /* 单测不模拟关闭态 */ }
}

const verifier = {
  async verifyAccess(token: string) {
    if (token !== 'valid') throw new Error('bad token')
    return { principal: { userId: 1, tenantId: 7 } }
  },
}

const subscribeFrame = (subscribed = true) =>
  JSON.stringify({ type: ALARM_SUBSCRIBE_TYPE, content: JSON.stringify({ subscribed }) })

function parsed(socket: FakeSocket): Array<{ type: string; content: string }> {
  return socket.sent.map((text) => JSON.parse(text) as { type: string; content: string })
}

describe('告警 WS：鉴权与连接管理', () => {
  test('空令牌 / 校验失败返回 null，有效令牌解析出租户', async () => {
    const hub = new AlarmSocketHub(verifier)
    expect(await hub.authenticate(null)).toBeNull()
    expect(await hub.authenticate('')).toBeNull()
    expect(await hub.authenticate('bad')).toBeNull()
    expect(await hub.authenticate('valid')).toEqual({ tenantId: 7 })
  })

  test('add / remove 维护连接数，remove 幂等', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    expect(hub.size).toBe(0)
    hub.add(socket, 7)
    expect(hub.size).toBe(1)
    hub.remove(socket)
    hub.remove(socket)
    expect(hub.size).toBe(0)
  })

  test('订阅帧早于异步鉴权完成到达时，add 后仍然生效并收到广播', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    // 宿主 open() 里 await verifyAccess 期间，浏览器 onopen 已经发出订阅帧。
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({ type: 'iot.fault-alarm.created', payload: { alarmId: '42' } })).toBe(0)
    hub.add(socket, 7)
    expect(hub.broadcast({ type: 'iot.fault-alarm.created', payload: { alarmId: '42' } })).toBe(1)
    const frames = parsed(socket)
    expect(frames).toHaveLength(2)
    expect(JSON.parse(frames[0]!.content).type).toBe(`${ALARM_TOPIC}.subscribed`)
    expect(JSON.parse(frames[1]!.content).type).toBe('iot.fault-alarm.created')
  })
})

describe('告警 WS：帧协议', () => {
  test('ping 回 pong 字符串', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    hub.handleMessage(socket, 'ping')
    expect(socket.sent).toEqual(['pong'])
  })

  test('订阅帧回 subscribed 确认，格式与前端 parseAlarmFrame 一致', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    hub.handleMessage(socket, subscribeFrame(true))
    const frames = parsed(socket)
    expect(frames).toHaveLength(1)
    expect(frames[0]?.type).toBe('app-event')
    const event = JSON.parse(frames[0]!.content) as {
      topic: string
      type: string
      payload: { subscribed: boolean }
    }
    expect(event.topic).toBe(ALARM_TOPIC)
    expect(event.type).toBe(`${ALARM_TOPIC}.subscribed`)
    expect(event.payload.subscribed).toBe(true)
  })

  test('非法 JSON / 非订阅帧被忽略，不产生输出', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    hub.handleMessage(socket, 'not-json')
    hub.handleMessage(socket, JSON.stringify({ type: 'other', content: '{}' }))
    expect(socket.sent).toHaveLength(0)
  })
})

describe('告警 WS：事件源联通', () => {
  test('未订阅的连接收不到广播；订阅后收到 app-event 告警帧', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42', alarmLevel: '5' },
      tenantId: 7,
    })).toBe(0)
    expect(socket.sent).toHaveLength(0)

    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42', alarmLevel: '5' },
      tenantId: 7,
    })).toBe(1)
    const frames = parsed(socket)
    const alarmFrame = frames.at(-1)!
    expect(alarmFrame.type).toBe('app-event')
    const event = JSON.parse(alarmFrame.content) as {
      topic: string
      type: string
      payload: Record<string, unknown>
    }
    expect(event.topic).toBe(ALARM_TOPIC)
    expect(event.type).toBe('iot.fault-alarm.created')
    expect(event.payload.alarmId).toBe('42')
  })

  test('租户编号字符串与数字混用时仍能推送', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7' as never)
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42' },
      tenantId: 7,
    })).toBe(1)
  })

  test('租户隔离：事件租户与连接租户不同则不推送', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.recovered',
      payload: { alarmId: '42' },
      tenantId: 99,
    })).toBe(0)
    expect(parsed(socket)).toHaveLength(1) // 只有订阅确认，没有告警帧
  })

  test('事件总线 emit 直达订阅者（宿主接线等价验证）', () => {
    clearAlarmEventListeners()
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, 7)
    hub.handleMessage(socket, subscribeFrame(true))
    const unsubscribe = subscribeAlarmEvents((event) => hub.broadcast(event))

    emitAlarmEvent({ type: 'iot.fault-alarm.updated', payload: { alarmId: '88' } })
    const frames = parsed(socket)
    expect(frames).toHaveLength(2)
    expect(JSON.parse(frames[1]!.content).type).toBe('iot.fault-alarm.updated')

    unsubscribe()
    clearAlarmEventListeners()
  })
})
