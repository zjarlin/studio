/**
 * Vue 生命周期包装：组件激活/挂载时启动，停用/卸载时停止并释放可见性监听。
 *
 * 与核心的 `createVisibilityPolling` 分开，是为了让节奏逻辑能在 node:test 里用假时钟
 * 验证，不依赖 Vue 组件实例。同一次挂载里 onMounted 与 onActivated 都会调 start，
 * start 本身幂等，不会建出两个定时器。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted } from 'vue'
import { createVisibilityPolling } from './visibility-polling.mjs'

export interface VisibilityPollingOptions {
  readonly callback: () => void | Promise<void>
  readonly intervalMs: number
  readonly enabled?: () => boolean
  readonly immediate?: boolean
  readonly clock?: Parameters<typeof createVisibilityPolling>[0]['clock']
}

export function useVisibilityPolling(options: VisibilityPollingOptions) {
  const polling = createVisibilityPolling(options)
  onMounted(() => polling.start())
  onActivated(() => polling.start())
  onDeactivated(() => polling.stop())
  onBeforeUnmount(() => polling.dispose())
  return polling
}
