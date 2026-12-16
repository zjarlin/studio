/**
 * 告警 WebSocket 的连接与帧协议（本批只做实时弹窗，不做 outbox 补发）。
 *
 * 前端契约见 `frontend/views/iot/alert/alarm/alarmSocket.mjs`：
 * - 地址 `<apiBase>/iot/alarm-ws?token=...&lastEventId=...`
 * - 订阅帧 `{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}`
 * - 推送帧 `{"type":"app-event","content":"<event JSON>"}`，事件 topic `iot.fault-alarm`
 * - 心跳：客户端发 `ping`，服务端回 `pong`
 *
 * 宿主的 `Bun.serve` 只负责 upgrade 与把 socket 交给 Hub；token 校验、
 * 订阅鉴权与事件广播都在这里，宿主不需要知道告警业务。
 */
import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { ALARM_TOPIC } from '../socket-protocol.ts'
import { canonicalTenantId } from '@zjarlin/platform-http-contract/shared'

/** JWT 校验端口：由宿主把 system-auth 的 verifyAccess 绑进来。 */
export interface AlarmTokenVerifier {
  verifyAccess(token: string): Promise<{
    readonly principal: {
      readonly userId: number
      /** JWT 侧可能按字符串签发；租户号必须原样保留，不能经过 `Number()`。 */
      readonly tenantId?: string | number | null
    }
  }>
}

/**
 * 宿主 socket 的最小面。Bun 的 `ServerWebSocket` 天然满足这三个成员；
 * 声明成结构类型是为了让 Hub 不 import Bun 类型（契约测试在无 Bun 环境下也能用）。
 *
 * 不声明 `data`：`Bun.serve<T>` 的 `ServerWebSocket<T>.data` 由宿主的泛型 T 决定，
 * 在宿主未声明泛型时是 `undefined`。Hub 用内部 WeakMap 记 tenantId，不碰 socket.data，
 * 于是既不与宿主的 upgrade data 冲突，也不依赖宿主选哪种泛型。
 */
export interface AlarmSocketConnection {
  readonly readyState: number
  send(data: string): void
  close(): void
}

type Socket = AlarmSocketConnection

interface Connection {
  readonly tenantId: string | null
  /** 登录用户编号：通知策略的 WebSocket 渠道按收件人定向推送时要按它筛选。 */
  readonly userId: string | null
  subscribed: boolean
}

const SUBSCRIBE_TYPE = 'iot.fault-alarm.subscribe'

/** 告警事件入口：由采集/规则/生命周期侧在告警变化时调用。 */
export interface AlarmEvent {
  readonly type: 'iot.fault-alarm.created' | 'iot.fault-alarm.updated' | 'iot.fault-alarm.recovered'
  readonly payload: Readonly<Record<string, unknown>>
  readonly tenantId?: string | null
}

export class AlarmSocketHub {
  private readonly connections = new Map<Socket, Connection>()
  /**
   * 异步鉴权窗口里到达的订阅帧。
   *
   * 宿主的 `open()` 是 async（要 verifyAccess），浏览器在 `onopen` 里立刻发订阅帧；
   * 这一帧可能早于 `add()` 到达。此前 `handleMessage` 查不到连接就直接 return，
   * 连接随后永远停在 `subscribed=false`，告警事件被 `broadcast()` 全部跳过 ——
   * 投递回执仍显示 WebSocket 渠道 SENT（那个回执只是占位数，见 notify-channel-sender），
   * 但页面上一条通知都没有。这里把订阅意图暂存，鉴权完成后在 `add()` 里补上。
   */
  private readonly pendingSubscriptions = new WeakMap<Socket, boolean>()

  constructor(private readonly verifier: AlarmTokenVerifier) {}

  /** upgrade 阶段校验 token；失败返回 false，宿主据此拒绝握手。 */
  async authenticate(token: string | null): Promise<{ tenantId: string | null; userId: string | null } | null> {
    if (token === null || token === '') return null
    try {
      const claims = await this.verifier.verifyAccess(token)
      return {
        tenantId: normalizeTenant(claims.principal.tenantId),
        // 旧实现只回 tenantId，把 userId 丢了 —— 广播能按租户隔离，却没有
        // 「按收件人定向推」的依据（连接表里没存用户）。这里补回来。
        userId: normalizeUserId(claims.principal.userId),
      }
    } catch {
      return null
    }
  }

  add(socket: Socket, tenantId: string | null, userId: string | null = null): void {
    const subscribed = this.pendingSubscriptions.get(socket) === true
    this.pendingSubscriptions.delete(socket)
    this.connections.set(socket, {
      tenantId: normalizeTenant(tenantId),
      userId: normalizeUserId(userId),
      subscribed,
    })
    if (subscribed) {
      socket.send(this.frame({ type: `${ALARM_TOPIC}.subscribed`, payload: { subscribed: true } }))
    }
  }

  remove(socket: Socket): void {
    this.connections.delete(socket)
    this.pendingSubscriptions.delete(socket)
  }

  /** 处理一帧客户端消息：ping → pong；订阅帧 → 订阅确认。 */
  handleMessage(socket: Socket, text: string): void {
    if (text === 'ping') {
      socket.send('pong')
      return
    }
    let frame: unknown
    try {
      frame = JSON.parse(text) as unknown
    } catch {
      return
    }
    if (frame === null || typeof frame !== 'object') return
    const candidate = frame as { readonly type?: unknown; readonly content?: unknown }
    if (candidate.type !== SUBSCRIBE_TYPE || typeof candidate.content !== 'string') return
    let content: unknown
    try {
      content = JSON.parse(candidate.content) as unknown
    } catch {
      return
    }
    const subscribed = content !== null && typeof content === 'object'
      && (content as { readonly subscribed?: unknown }).subscribed === true
    const connection = this.connections.get(socket)
    if (connection === undefined) {
      // 鉴权还没完成：记住订阅意图，add() 时再生效并回确认帧。
      this.pendingSubscriptions.set(socket, subscribed)
      return
    }
    connection.subscribed = subscribed
    socket.send(this.frame({
      type: `${ALARM_TOPIC}.${subscribed ? 'subscribed' : 'unsubscribed'}`,
      payload: { subscribed },
    }))
  }

  /** 补发：只发给当前连接，不要求已订阅（重连时订阅确认可能还没到）。 */
  replayTo(socket: Socket, event: AlarmEvent): void {
    if (socket.readyState !== 1) return
    socket.send(this.frame(event))
  }

  /** 广播告警事件；只发给已订阅且租户匹配的连接。 */
  broadcast(event: AlarmEvent): number {
    const frame = this.frame(event)
    let sent = 0
    const eventTenant = normalizeTenant(event.tenantId)
    for (const [socket, connection] of this.connections) {
      if (!connection.subscribed) continue
      // 连接与事件两侧都保留十进制字符串再比。19 位租户若先转 Number，
      // 相邻两个租户会舍入成同一个值，跨租户事件就会静默串到别人的弹窗。
      if (eventTenant !== null && connection.tenantId !== null
        && connection.tenantId !== eventTenant) continue
      if (socket.readyState !== 1) continue
      socket.send(frame)
      sent += 1
    }
    return sent
  }

  /**
   * 按收件人用户编号定向推送（通知策略 channel=4 的落点）。
   *
   * 帧格式与 `broadcast()` 完全一样，只把筛选条件换成「用户编号相等」；
   * 不要求已订阅，与 `replayTo()` 同口径 —— 刚连上还没来得及发订阅帧的
   * 浏览器也应该收到策略投给它的通知。返回实际送达的连接数，0 表示
   * 该用户当前不在线（调用方据此把回执标成 FAILED，而不是假 SENT）。
   */
  sendToUser(
    userId: string,
    event: { readonly type: string; readonly payload: Readonly<Record<string, unknown>> },
  ): number {
    const frame = this.frame(event)
    let sent = 0
    for (const [socket, connection] of this.connections) {
      if (connection.userId !== userId) continue
      if (socket.readyState !== 1) continue
      socket.send(frame)
      sent += 1
    }
    return sent
  }

  get size(): number {
    return this.connections.size
  }

  private frame(event: { readonly type: string; readonly payload: Readonly<Record<string, unknown>> }): string {
    return JSON.stringify({ type: 'app-event', content: JSON.stringify({ topic: ALARM_TOPIC, ...event }) })
  }
}

function normalizeTenant(value: unknown): string | null {
  if (value === null || value === undefined) return null
  try {
    return canonicalTenantId(String(value))
  } catch {
    // 鉴权层已把坏令牌收敛为 null；广播载荷里的坏租户也按无租户处理，不能让一条
    // 脏事件打断同批其它实时帧。
    return null
  }
}

function normalizeUserId(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  const userId = String(value)
  return /^[1-9]\d*$/.test(userId) ? userId : null
}


/** 告警 WebSocket Hub 工厂；token 校验端口由宿主传入。 */
export const ALARM_SOCKET_HUB_FACTORY: ServiceToken<AlarmSocketHubFactory> =
  Symbol.for('zjarlin.iot-alert.alarm-socket-hub-factory') as ServiceToken<AlarmSocketHubFactory>

@Single(ALARM_SOCKET_HUB_FACTORY)
export class AlarmSocketHubFactory {
  create(verifier: AlarmTokenVerifier): AlarmSocketHub {
    return new AlarmSocketHub(verifier)
  }
}
