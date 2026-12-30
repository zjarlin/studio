import { ref } from 'vue'
import { clampCanvasZoom, wheelCanvasZoomFactor, zoomCanvasAt } from './viewport.mjs'

export interface CanvasViewportLayer {
  x?: number
  y?: number
  scaleX?: number
  set(value: { x?: number; y?: number; scaleX?: number; scaleY?: number }): void
}

interface CanvasViewportOptions {
    layer: () => CanvasViewportLayer | undefined
    surface: () => HTMLElement | undefined
    onViewport: () => void
}

/** CanvasSurface 的浏览器视口交互：滚轮缩放、中键/Alt 拖拽平移与监听清理。 */
export function useCanvasViewport(options: CanvasViewportOptions) {
  const panning = ref(false)
  let pan: { clientX: number; clientY: number; x: number; y: number } | null = null

  function zoomAt(factor: number, clientX?: number, clientY?: number) {
    const layer = options.layer()
    const surface = options.surface()
    if (!layer || !surface) {
      return
    }
    const bounds = surface.getBoundingClientRect()
    const view = zoomCanvasAt(
      { x: layer.x ?? 0, y: layer.y ?? 0, scale: layer.scaleX ?? 1 },
      factor,
      {
        x: (clientX ?? bounds.left + bounds.width / 2) - bounds.left,
        y: (clientY ?? bounds.top + bounds.height / 2) - bounds.top
      }
    )
    layer.set({
      x: view.x,
      y: view.y,
      scaleX: clampCanvasZoom(view.scale),
      scaleY: clampCanvasZoom(view.scale)
    })
    options.onViewport()
  }

  function zoom(factor: number) {
    zoomAt(factor)
  }

  /** Ctrl/⌘ + 滚轮缩放；普通滚轮仍交给 Leafer 平移。 */
  function onWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) {
      return
    }
    event.preventDefault()
    zoomAt(wheelCanvasZoomFactor(event.deltaY), event.clientX, event.clientY)
  }

  /** 中键，或 Alt + 左键拖拽平移（CAD / Figma 手感），不打断图元选择。 */
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 1 && !(event.button === 0 && event.altKey)) {
      return
    }
    const layer = options.layer()
    if (!layer) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    pan = {
      clientX: event.clientX,
      clientY: event.clientY,
      x: layer.x ?? 0,
      y: layer.y ?? 0
    }
    panning.value = true
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
  }

  function onPointerMove(event: PointerEvent) {
    const layer = options.layer()
    if (!pan || !layer) {
      return
    }
    layer.set({
      x: pan.x + event.clientX - pan.clientX,
      y: pan.y + event.clientY - pan.clientY
    })
    options.onViewport()
  }

  function onPointerUp() {
    stop()
  }

  function stop() {
    pan = null
    panning.value = false
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
  }

  return { panning, zoom, onWheel, onPointerDown, stop }
}
