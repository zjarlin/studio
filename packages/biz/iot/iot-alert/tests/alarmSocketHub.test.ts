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

/** 超过 JS 安全整数的租户号；相邻两个值经过 `Number()` 会落到同一个双精度数。 */
const LARGE_TENANT = '9223372036854775807'
const ADJACENT_LARGE_TENANT = '9223372036854775806'
const LARGE_USER = '9223372036854775807'
const ADJACENT_LARGE_USER = '9223372036854775806'

class FakeSocket implements AlarmSocketConnection {
  readyState = 1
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

const largeTenantVerifier = {
  async verifyAccess(token: string) {
    if (token !== 'valid') throw new Error('bad token')
    return { principal: { userId: 1, tenantId: LARGE_TENANT } }
  },
}

const leadingZeroTenantVerifier = {
  async verifyAccess(token: string) {
    if (token !== 'valid') throw new Error('bad token')
    return { principal: { userId: 1, tenantId: '0002002' } }
  },
}

const subscribeFrame = (subscribed = true) =>
  JSON.stringify({ type: ALARM_SUBSCRIBE_TYPE, content: JSON.stringify({ subscribed }) })

function parsed(socket: FakeSocket): Array<{ type: string; content: string }> {
  return socket.sent.map((text) => JSON.parse(text) as { type: string; content: string })
}

describe('告警 WS：鉴权与连接管理', () => {
  test('空令牌 / 校验失败返回 null，有效令牌解析出字符串租户', async () => {
    const hub = new AlarmSocketHub(verifier)
    expect(await hub.authenticate(null)).toBeNull()
    expect(await hub.authenticate('')).toBeNull()
    expect(await hub.authenticate('bad')).toBeNull()
    // 通知策略 channel=4 要按收件人定向推，鉴权结果必须同时带回 userId。
    expect(await hub.authenticate('valid')).toEqual({ tenantId: '7', userId: '1' })
  })

  test('19 位租户鉴权后仍以字符串返回，不经过 Number 舍入', async () => {
    const hub = new AlarmSocketHub(largeTenantVerifier)
    expect(await hub.authenticate('valid')).toEqual({ tenantId: LARGE_TENANT, userId: '1' })
  })

  test('前导零租户统一 normalized 后再做广播隔离', async () => {
    const hub = new AlarmSocketHub(leadingZeroTenantVerifier)
    expect(await hub.authenticate('valid')).toEqual({ tenantId: '2002', userId: '1' })
    const socket = new FakeSocket()
    hub.add(socket, '0002002')
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({ type: 'iot.fault-alarm.created', payload: { alarmId: '42' }, tenantId: '2002' })).toBe(1)
    expect(hub.broadcast({ type: 'iot.fault-alarm.created', payload: { alarmId: '43' }, tenantId: '0002002' })).toBe(1)
  })

  test('add / remove 维护连接数，remove 幂等', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    expect(hub.size).toBe(0)
    hub.add(socket, '7')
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
    hub.add(socket, '7')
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
    hub.add(socket, '7')
    hub.handleMessage(socket, 'ping')
    expect(socket.sent).toEqual(['pong'])
  })

  test('订阅帧回 subscribed 确认，格式与前端 parseAlarmFrame 一致', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7')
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
    hub.add(socket, '7')
    hub.handleMessage(socket, 'not-json')
    hub.handleMessage(socket, JSON.stringify({ type: 'other', content: '{}' }))
    expect(socket.sent).toHaveLength(0)
  })
})

/**
 * 通知策略 channel=4 的定向推送。与 `broadcast()` 的区别只有筛选条件：
 * 这里按登录用户编号投递，不要求订阅（刚连上还没发订阅帧也该收到通知），
 * 返回送达连接数，0 表示用户离线 —— 发送器据此标 FAILED 而不是假 SENT。
 */
describe('告警 WS：通知策略定向推送', () => {
  const delivery = {
    type: 'iot.fault-alarm.created',
    payload: {
      eventId: 'evt-9:notify:1',
      level: 5,
      channel: 4,
      notifyDelivery: true,
      alarmLevel: 5,
      alarmContent: '模板渲染后的正文',
      title: '告警通知',
    },
  }

  test('只推给目标用户，不推给同租户的其他用户与匿名连接', () => {
    const hub = new AlarmSocketHub(verifier)
    const mine = new FakeSocket()
    const other = new FakeSocket()
    const anonymous = new FakeSocket()
    hub.add(mine, '7', '1')
    hub.add(other, '7', '2')
    hub.add(anonymous, '7') // 没带 userId 的旧调用点仍可编译，但不该收到定向帧

    expect(hub.sendToUser('1', delivery)).toBe(1)
    expect(mine.sent).toHaveLength(1)
    expect(other.sent).toHaveLength(0)
    expect(anonymous.sent).toHaveLength(0)
  })

  test('不要求已订阅；未订阅的目标连接也收到，且不影响广播订阅状态', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7', '1')
    expect(hub.sendToUser('1', delivery)).toBe(1)
    expect(socket.sent).toHaveLength(1)
    // 定向推送不能把连接悄悄标成 subscribed，否则后续全局告警会多推一份。
    expect(hub.broadcast({ type: 'iot.fault-alarm.created', payload: { alarmId: '42' }, tenantId: '7' })).toBe(0)
    expect(socket.sent).toHaveLength(1)
  })

  test('已订阅的目标连接同样收到，且帧格式与前端 parseAlarmFrame 一致', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7', '1')
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.sendToUser('1', delivery)).toBe(1)

    const frames = parsed(socket)
    const frame = frames.at(-1)!
    expect(frame.type).toBe('app-event')
    const event = JSON.parse(frame.content) as {
      topic: string
      type: string
      payload: Record<string, unknown>
    }
    expect(event.topic).toBe(ALARM_TOPIC)
    expect(event.type).toBe('iot.fault-alarm.created')
    // 前端靠这个标记区分「策略定向投递」与「全局告警广播」，不推进重连游标。
    expect(event.payload.notifyDelivery).toBe(true)
    expect(event.payload.alarmContent).toBe('模板渲染后的正文')
    expect(event.payload.title).toBe('告警通知')
  })

  test('用户离线 / 连接已关闭 / 被 remove 后返回 0，不产生任何帧', () => {
    const hub = new AlarmSocketHub(verifier)
    const closed = new FakeSocket()
    hub.add(closed, '7', '1')
    closed.readyState = 3
    const removed = new FakeSocket()
    hub.add(removed, '7', '1')
    hub.remove(removed)

    expect(hub.sendToUser('1', delivery)).toBe(0)
    expect(closed.sent).toHaveLength(0)
    expect(hub.sendToUser('999', delivery)).toBe(0)
    expect(removed.sent).toHaveLength(0)
  })

  test('19 位用户编号按十进制字符串匹配，相邻编号不串线', () => {
    const hub = new AlarmSocketHub(verifier)
    const target = new FakeSocket()
    const adjacent = new FakeSocket()
    hub.add(target, '7', LARGE_USER)
    hub.add(adjacent, '7', ADJACENT_LARGE_USER)
    expect(hub.sendToUser(LARGE_USER, delivery)).toBe(1)
    expect(target.sent).toHaveLength(1)
    expect(adjacent.sent).toHaveLength(0)
  })
})

describe('告警 WS：事件源联通', () => {
  test('未订阅的连接收不到广播；订阅后收到 app-event 告警帧', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7')
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42', alarmLevel: '5' },
      tenantId: '7',
    })).toBe(0)
    expect(socket.sent).toHaveLength(0)

    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42', alarmLevel: '5' },
      tenantId: '7',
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

  test('19 位租户广播：连接与事件字符串相等时送达', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, LARGE_TENANT)
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42' },
      tenantId: LARGE_TENANT,
    })).toBe(1)
  })

  test('19 位租户只差 1 时仍按字符串隔离，不会误投给相邻租户', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, LARGE_TENANT)
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: '42' },
      tenantId: ADJACENT_LARGE_TENANT,
    })).toBe(0)
    expect(parsed(socket)).toHaveLength(1) // 只有订阅确认，没有告警帧
  })

  test('租户隔离：事件租户与连接租户不同则不推送', () => {
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7')
    hub.handleMessage(socket, subscribeFrame(true))
    expect(hub.broadcast({
      type: 'iot.fault-alarm.recovered',
      payload: { alarmId: '42' },
      tenantId: '99',
    })).toBe(0)
    expect(parsed(socket)).toHaveLength(1) // 只有订阅确认，没有告警帧
  })

  test('事件总线 emit 直达订阅者（宿主接线等价验证）', () => {
    clearAlarmEventListeners()
    const hub = new AlarmSocketHub(verifier)
    const socket = new FakeSocket()
    hub.add(socket, '7')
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
