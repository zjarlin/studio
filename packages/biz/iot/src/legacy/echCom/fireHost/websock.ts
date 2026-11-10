import { ref, onUnmounted } from 'vue'
import { getAccessToken } from '@ui-kit/host'
import type { Ref } from 'vue'

interface WebSocketOptions {
  url?: string
  heartbeatInterval?: number  // 心跳间隔（毫秒），默认 30000
  heartbeatMsg?: string       // 心跳消息
  maxRetryTimes?: number      // 最大重连次数，默认 5
  retryInterval?: number      // 重连间隔（毫秒），默认 3000
  onMessage?: (data: any) => void
  onOpen?: () => void
  onError?: (error: Event) => void
}

interface UseWebSocketReturn {
  socket: Ref<WebSocket | null>
  isConnected: Ref<boolean>
  send: (data: string | object) => boolean
  close: () => void
  retryCount: Ref<number>
}

export function useWebSocket(options: WebSocketOptions = {}): UseWebSocketReturn {
  const {
    url = import.meta.env.VITE_WS_URL + `?token=${getAccessToken()}`,
    heartbeatInterval = 30000,
    heartbeatMsg = 'ping',
    maxRetryTimes = 5,
    retryInterval = 3000,
    onMessage,
    onOpen,
    onError,
  } = options

  const socket: Ref<WebSocket | null> = ref(null)
  const isConnected = ref(false)
  const retryCount = ref(0)
  const isManualClose = ref(false)

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  // 清理心跳
  const clearHeartbeat = () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  // 启动心跳
  const startHeartbeat = () => {
    clearHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (socket.value && socket.value.readyState === WebSocket.OPEN) {
        socket.value.send(heartbeatMsg)
      }
    }, heartbeatInterval)
  }

  // 清理重连定时器
  const clearReconnect = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  // 建立连接
  const connect = () => {
    // 如果已有连接，先关闭
    if (socket.value) {
      socket.value.close()
      socket.value = null
    }

    try {
      socket.value = new WebSocket(url)

      socket.value.onopen = () => {
        console.log('WebSocket 连接成功')
        isConnected.value = true
        retryCount.value = 0
        isManualClose.value = false
        startHeartbeat()
        onOpen?.()
      }

      socket.value.onmessage = (event: MessageEvent) => {
        // 过滤心跳响应
        if (event.data === heartbeatMsg || event.data === 'pong') return

        try {
          const data = JSON.parse(event.data)
          onMessage?.(data)
        } catch {
          onMessage?.(event.data)
        }
      }

      socket.value.onerror = (error: Event) => {
        console.error('WebSocket 错误:', error)
        onError?.(error)
      }

      socket.value.onclose = (event: CloseEvent) => {
        console.log('WebSocket 已关闭', event.code, event.reason)
        isConnected.value = false
        clearHeartbeat()

        // 非手动关闭，执行重连
        if (!isManualClose.value && retryCount.value < maxRetryTimes) {
          retryCount.value++
          console.log(`第 ${retryCount.value} 次重连...`)
          reconnectTimer = setTimeout(connect, retryInterval)
        } else if (!isManualClose.value) {
          console.error('重连次数已达上限')
        }
      }
    } catch (error) {
      console.error('WebSocket 创建失败:', error)
    }
  }

  // 发送消息
  const send = (data: string | object): boolean => {
    if (!socket.value || socket.value.readyState !== WebSocket.OPEN) {
      console.warn('WebSocket 未连接')
      return false
    }

    const message = typeof data === 'string' ? data : JSON.stringify(data)
    socket.value.send(message)
    return true
  }

  // 手动关闭（不再重连）
  const close = () => {
    isManualClose.value = true
    clearReconnect()
    clearHeartbeat()
    if (socket.value) {
      socket.value.close()
    }
    socket.value = null
  }

  // 自动连接
  connect()

  // 组件卸载时清理
  onUnmounted(() => {
    close()
  })

  return {
    socket,
    isConnected,
    send,
    close,
    retryCount,
  }
}

// 使用示例
// const { socket, isConnected, send, close, retryCount } = useWebSocket({
//   onMessage: (data) => {
//     console.log('收到消息:', data)
//   }
// })