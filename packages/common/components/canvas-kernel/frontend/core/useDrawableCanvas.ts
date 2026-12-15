import {
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  onUpdated,
  ref,
  watch,
  type Ref
} from 'vue'
import {
  paintDrawableItems,
  supportsDrawableDom,
  type DrawableCanvas,
  type DrawableContext,
  type DrawableItem,
  type DrawableViewport
} from './drawable-dom'

// 独占自己的叠加 canvas；不订阅、不清空 Leafer 主画布。
export function useDrawableCanvas(
  root: Ref<HTMLElement | undefined>,
  canvas: Ref<DrawableCanvas | undefined>,
  options: {
    items: () => DrawableItem[]
    viewport: () => DrawableViewport
    renderer: () => 'auto' | 'dom'
    continuous: () => boolean
  }
) {
  const native = ref(false)
  const reason = ref('pending')
  let context: DrawableContext | null = null
  let observer: ResizeObserver | undefined
  let pixelQuery: MediaQueryList | undefined
  let frame = 0
  let watchdog: ReturnType<typeof setTimeout> | undefined
  let active = false
  let disposed = false
  let failed = false
  let generation = 0
  let paints = 0
  let paintMsTotal = 0
  let paintMsLast = 0

  function cancelPending() {
    cancelAnimationFrame(frame)
    frame = 0
    clearTimeout(watchdog)
    watchdog = undefined
  }

  function fallback(message: string, permanent = false) {
    const focused = document.activeElement
    const restoreFocus = focused instanceof HTMLElement && canvas.value?.contains(focused)
    cancelPending()
    failed ||= permanent
    native.value = false
    reason.value = message
    // Teleport 移动真实节点可能使浏览器丢失焦点；组件实例与输入值均保留。
    if (restoreFocus) {
      void nextTick(() => focused.isConnected && focused.focus({ preventScroll: true }))
    }
  }

  function requestPaint() {
    if (!active || disposed || !native.value || !canvas.value?.clientWidth || document.hidden) {
      return
    }
    try {
      canvas.value.requestPaint!()
      // 不支持实际 paint 的环境也要回退；只在可见且非空时计时。
      if (watchdog === undefined && options.items().length) {
        watchdog = setTimeout(() => fallback('paint-timeout', true), 2000)
      }
    } catch (error) {
      fallback(error instanceof Error ? error.message : String(error), true)
    }
  }

  function onPaint() {
    if (!active || disposed || !native.value || !canvas.value || !context) {
      return
    }
    try {
      const started = performance.now()
      paintDrawableItems(canvas.value, context, options.items(), options.viewport())
      paintMsLast = performance.now() - started
      paintMsTotal += paintMsLast
      paints++
      clearTimeout(watchdog)
      watchdog = undefined
      if (reason.value !== 'native') {
        reason.value = 'native'
      }
      if (options.continuous() && !frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          requestPaint()
        })
      }
    } catch (error) {
      fallback(error instanceof Error ? error.message : String(error), true)
    }
  }

  function resize() {
    if (!active || !native.value || !canvas.value || !root.value) {
      return
    }
    const width = Math.max(1, Math.round(root.value.clientWidth * window.devicePixelRatio))
    const height = Math.max(1, Math.round(root.value.clientHeight * window.devicePixelRatio))
    if (canvas.value.width !== width) {
      canvas.value.width = width
    }
    if (canvas.value.height !== height) {
      canvas.value.height = height
    }
    requestPaint()
  }

  // 屏幕之间移动窗口可能只改变 DPR；每次变化后重新订阅当前分辨率。
  function watchPixelRatio() {
    pixelQuery?.removeEventListener('change', watchPixelRatio)
    pixelQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    pixelQuery.addEventListener('change', watchPixelRatio)
    resize()
  }

  async function configure() {
    const current = ++generation
    if (!active || disposed || !canvas.value) {
      return
    }
    if (options.renderer() === 'dom') {
      fallback('requested-dom')
      return
    }
    if (failed) {
      return
    }
    context = canvas.value.getContext('2d') as DrawableContext | null
    if (!supportsDrawableDom(canvas.value, context)) {
      fallback('unsupported')
      return
    }
    if ('content' in canvas.value) {
      canvas.value.setAttribute('content', 'drawable')
    } else {
      canvas.value.setAttribute('layoutsubtree', '')
    }
    native.value = true
    reason.value = 'pending-paint'
    // 等 Teleport 把同一批节点移入 canvas，不能在挂载前取 paint record。
    await nextTick()
    if (current === generation && active && !disposed) {
      resize()
    }
  }

  function visibilityChanged() {
    if (document.hidden) {
      cancelPending()
    } else {
      resize()
    }
  }

  function resume() {
    if (active || disposed || !canvas.value || !root.value) {
      return
    }
    active = true
    canvas.value.addEventListener('paint', onPaint)
    observer = new ResizeObserver(resize)
    observer.observe(root.value)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', visibilityChanged)
    watchPixelRatio()
    void configure()
  }

  function suspend() {
    active = false
    generation++
    cancelPending()
    observer?.disconnect()
    pixelQuery?.removeEventListener('change', watchPixelRatio)
    canvas.value?.removeEventListener('paint', onPaint)
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', visibilityChanged)
  }

  onMounted(resume)
  onActivated(resume)
  onDeactivated(suspend)
  onBeforeUnmount(() => {
    disposed = true
    suspend()
    context = null
  })
  onUpdated(requestPaint)
  watch(options.renderer, configure)
  watch(options.continuous, () => {
    cancelAnimationFrame(frame)
    frame = 0
    requestPaint()
  })
  return {
    native,
    reason,
    requestPaint,
    paintCount: () => paints,
    paintStats: () => ({
      count: paints,
      totalMs: paintMsTotal,
      lastMs: paintMsLast,
      avgMs: paints ? paintMsTotal / paints : 0
    })
  }
}
