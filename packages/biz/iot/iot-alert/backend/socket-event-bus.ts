/**
 * 告警事件的进程内端口：告警状态变化 → WebSocket 实时弹窗。
 *
 * 为什么不用 DI：宿主在 `Bun.serve` 的 CompiletimePlugin 里构造 `AlarmSocketHub`，
 * 那时 DI 容器已完成装配；`AlarmRepository` 又是通过 `@Single()` 由 Cordis 单例化的。
 * 再引入一个 DI token 会踩 `@optionalInject` 的 eager 单例冻结陷阱（见 cordis-ext
 * 的 optional-injection.ts）：测试夹具不绑该 token 时单例被冻成 undefined，绑了也不回头。
 *
 * 这里用一个模块级、单进程内的订阅表：宿主在 `open` 接线时 `subscribe`，仓库在状态
 * 落库成功后 `emit`。契约测试走 `startSqliteApp()`（不加载宿主的 WS 插件），没有订阅者，
 * `emit` 就是 no-op，不会污染 HTTP 契约。
 */
import type { AlarmEvent } from './service/alarm-socket-hub.ts'

type Listener = (event: AlarmEvent) => void

const listeners = new Set<Listener>()

/** 宿主 WS 插件调用：注册一个接收者，返回退订函数。 */
export function subscribeAlarmEvents(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 告警状态变化后调用；没有订阅者时是 no-op。 */
export function emitAlarmEvent(event: AlarmEvent): void {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch {
      // 广播失败不能回滚已经落库的状态变化；宿主侧 hub 自身也会跳过离线连接。
    }
  }
}

/** 仅供测试夹具清理订阅表，生产代码不调用。 */
export function clearAlarmEventListeners(): void {
  listeners.clear()
}
