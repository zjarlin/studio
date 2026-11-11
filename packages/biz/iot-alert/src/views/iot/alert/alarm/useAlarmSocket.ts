import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { ElNotification } from 'element-plus'
import { getAccessToken, getTenantId, sessionRevision } from '@ui-kit/host'
import {
  alarmNotificationText,
  alarmNotificationType,
  alarmSocketUrl,
  parseAlarmFrame,
  subscribeFrame
} from './alarmSocket.mjs'

/** 连上后最多重试几次；恢复登录态（会话修订号变化）会立刻重建连接。 */
const MAX_RETRY = 5
const RETRY_INTERVAL = 3000
const HEARTBEAT_INTERVAL = 30_000

interface DesktopAlarmBridge {
  watch: (token: string) => Promise<{ connected: boolean }>
  onEvent: (listener: (text: string) => void) => () => void
}

declare global {
  interface Window {
    iotPlatformAlarm?: DesktopAlarmBridge
  }
}

export interface AlarmSocketOptions {
  /** 管理端前缀，例如 `/iot-platform/admin-api`。 */
  apiBase: string
  /** 是否弹窗提醒；关掉只保持订阅（例如运行态展示页）。 */
  notify?: Ref<boolean> | boolean
}

/**
 * 告警 WebSocket 订阅。
 *
 * 登录后自动建连并订阅，收到 `iot.fault-alarm.created` 等事件时弹一条通知；
 * 断线按退避重连，退出登录/切租户时断开并等下一次登录再连。
 * 提醒只有一个可见入口（右上角通知），不再额外造告警中心之外的页面。
 */
export function useAlarmSocket(options: AlarmSocketOptions) {
  const connected = ref(false)
  let socket: WebSocket | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryCount = 0
  let closedByUser = false
  // 用令牌内容做去重：同一会话里 authRevision 抖动不应该反复重建连接。
  let activeToken = ''

  const notifyEnabled = () =>
    typeof options.notify === 'boolean' ? options.notify : options.notify?.value !== false

  // 浏览器直连与桌面主进程转发共用同一段解析/弹窗逻辑，只写一份。
  const showAlarm = (text: string) => {
    const frame = parseAlarmFrame(text)
    if (!frame || frame.kind !== 'alarm' || !notifyEnabled()) return
    const { title, message } = alarmNotificationText(frame)
    ElNotification({
      title,
      message,
      type: alarmNotificationType(frame.type, frame.payload.alarmLevel),
      duration: frame.type === 'iot.fault-alarm.recovered' ? 4000 : 8000,
      position: 'top-right'
    })
  }

  const clearTimers = () => {
    if (heartbeat) clearInterval(heartbeat)
    if (retryTimer) clearTimeout(retryTimer)
    heartbeat = null
    retryTimer = null
  }

  // 桌面宿主由主进程持有连接：这里只换令牌，不能再开一条直连（CSP 也不允许）。
  const desktop = () => (typeof window === 'undefined' ? undefined : window.iotPlatformAlarm)

  const disconnect = () => {
    closedByUser = true
    clearTimers()
    void desktop()?.watch('')
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
      try {
        socket.close()
      } catch {
        // 已关闭的连接再 close 会抛错，忽略即可。
      }
      socket = null
    }
    connected.value = false
    activeToken = ''
  }

  const connect = () => {
    const token = getAccessToken()
    if (!token) {
      disconnect()
      return
    }
    if (socket && activeToken === token) return
    const bridge = desktop()
    if (bridge) {
      disconnect()
      closedByUser = false
      activeToken = token
      bridge.watch(token).then(
        (result) => {
          connected.value = Boolean(result?.connected)
        },
        () => {
          connected.value = false
        }
      )
      return
    }
    disconnect()
    closedByUser = false
    activeToken = token

    let next: WebSocket
    try {
      next = new WebSocket(alarmSocketUrl(options.apiBase, token))
    } catch {
      scheduleRetry()
      return
    }
    socket = next

    next.onopen = () => {
      connected.value = true
      retryCount = 0
      next.send(subscribeFrame(true))
      heartbeat = setInterval(() => {
        if (next.readyState === WebSocket.OPEN) next.send('ping')
      }, HEARTBEAT_INTERVAL)
    }

    next.onmessage = ({ data }) => {
      if (typeof data === 'string') showAlarm(data)
    }

    next.onerror = () => {
      // 错误之后一定跟随 close，重连统一交给 onclose。
    }

    next.onclose = () => {
      clearTimers()
      connected.value = false
      if (closedByUser || activeToken !== token) return
      scheduleRetry()
    }
  }

  const scheduleRetry = () => {
    if (closedByUser) return
    if (retryCount >= MAX_RETRY) return
    retryCount += 1
    retryTimer = setTimeout(() => {
      retryTimer = null
      connect()
    }, RETRY_INTERVAL)
  }

  // 桌面主进程转发同一份 app-event 帧，解析与弹窗逻辑和浏览器完全一致。
  const stopBridge = desktop()?.onEvent(showAlarm)

  // 登录、退出、切租户、切项目都可能换掉令牌或租户；令牌不一致时重建连接。
  watch(
    () => [getAccessToken(), getTenantId(), sessionRevision.value] as const,
    () => connect(),
    { immediate: true }
  )

  onScopeDispose(() => {
    stopBridge?.()
    disconnect()
  })

  return { connected, reconnect: connect, disconnect }
}
