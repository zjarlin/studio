/**
 * 通知投递的渠道端口：用可变 holder 解开「发送器早绑定」与「WS Hub 晚创建」的时序。
 *
 * `AlarmSocketHub` 在宿主的 `HostServerCompiletimePlugin`（phase=final，Bun.serve 那一刻）
 * 才被创建，而 `DefaultNotifyChannelSender` 必须在宿主 `HostApplicationCompiletimePlugin`
 * 冻结 Controller 之前就绑定完（`routeAppsOf(root.di.getAll(ApiController))` 会把
 * `NotificationDispatcher` 单例连同它的 sender 一起解析掉，之后补绑不生效）。
 *
 * holder 本身不依赖 Bun / HTTP：宿主在 HostPorts 阶段建好实例并绑进容器，
 * HostServer 建好 Hub 后 `setHub()` 回填。发送器只依赖这个结构化接口。
 * 端口 token 用 `Symbol.for` 全局注册，宿主与本包从同一处 import，天然一致。
 */
/** 宿主只依赖 Hub 的「按用户定向推」这一个能力，不依赖它的帧协议细节。 */
export interface NotifySocketTarget {
  sendToUser(
    userId: number,
    event: { readonly type: string; readonly payload: Readonly<Record<string, unknown>> },
  ): number
}

export const NOTIFY_SOCKET_PORT = Symbol.for('zjarlin.iot-alert.notify-socket-port')

export class NotifySocketPort {
  private hub: NotifySocketTarget | null = null

  setHub(hub: NotifySocketTarget | null): void {
    this.hub = hub
  }

  /** 返回送达的连接数；0 = 用户不在线或 Hub 尚未就绪（调用方据此标 FAILED，不假 SENT）。 */
  sendToUser(
    userId: number,
    event: { readonly type: string; readonly payload: Readonly<Record<string, unknown>> },
  ): number {
    if (this.hub === null) return 0
    return this.hub.sendToUser(userId, event)
  }
}
