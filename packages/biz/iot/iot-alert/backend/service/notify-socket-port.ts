import { Single } from '@zjarlin/cordis-ext/backend'

/** Hub 认得的实时帧形状（主题由 Hub 的 frame() 统一补齐）。 */
export interface NotifySocketEvent {
  readonly type: string
  readonly payload: Readonly<Record<string, unknown>>
  readonly tenantId?: string | null
}

/**
 * 通知投递的渠道端口：用可变 holder 解开「发送器早绑定」与「WS Hub 晚创建」的时序。
 *
 * `AlarmSocketHub` 在宿主的 `HostServerCompiletimePlugin`（phase=final，Bun.serve 那一刻）
 * 才被创建，而真投递发送器要在 `HostPortsCompiletimePlugin` 阶段就注入给消费者 ——
 * 容器会在 GRM_DB 绑定那一刻提前实例化 `NotificationDispatcher` /
 * `NotifyTemplateSendService` 并冻住它们注入的发送器，之后补绑/替换不生效（见
 * `notify-channel-sender.ts` 的 delegate 注释）。
 *
 * holder 本身不依赖 Bun / HTTP：它由 `@Single(NOTIFY_SOCKET_PORT)` 自己登记进容器，
 * HostServer 建好 Hub 后 `setHub()` 回填。发送器只依赖这个结构化接口。
 * 端口 token 用 `Symbol.for` 全局注册，宿主与本包从同一处 import，天然一致。
 */
/** 宿主只依赖 Hub 的定向推 / 广播两个能力，不依赖它的帧协议细节。 */
export interface NotifySocketTarget {
  sendToUser(userId: string, event: NotifySocketEvent): number
  broadcast(event: NotifySocketEvent): number
}

export const NOTIFY_SOCKET_PORT = Symbol.for('zjarlin.iot-alert.notify-socket-port')

@Single(NOTIFY_SOCKET_PORT)
export class NotifySocketPort {
  private hub: NotifySocketTarget | null = null

  setHub(hub: NotifySocketTarget | null): void {
    this.hub = hub
  }

  /** 返回送达的连接数；0 = 用户不在线或 Hub 尚未就绪（调用方据此标 FAILED，不假 SENT）。 */
  sendToUser(userId: string, event: NotifySocketEvent): number {
    if (this.hub === null) return 0
    return this.hub.sendToUser(userId, event)
  }

  /**
   * 规则动作的全局弹窗：推给当前租户下所有已订阅连接。
   *
   * 0 表示 Hub 尚未就绪或此刻没有在线订阅者；规则执行记录据此写 SKIPPED，
   * 不伪造「已通知」。
   */
  broadcast(event: NotifySocketEvent): number {
    if (this.hub === null) return 0
    return this.hub.broadcast(event)
  }
}
