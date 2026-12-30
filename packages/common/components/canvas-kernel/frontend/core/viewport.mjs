// 画布视图的纯函数：缩放边界、锚点缩放与滚轮增量换算。
// 与 DOM/Leafer 无关，宿主只负责把结果写回 zoomLayer，测试可直接校验。

export const CANVAS_ZOOM_MIN = 0.15
export const CANVAS_ZOOM_MAX = 4

export function clampCanvasZoom(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 1
  return Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, numeric))
}

/**
 * 以画布内某一点为锚点缩放：锚点下的世界坐标保持不动。
 * `view` 与返回值都是 zoomLayer 的 `{ x, y, scale }`。
 */
export function zoomCanvasAt(view, factor, anchor) {
  const scale = clampCanvasZoom((view?.scale ?? 1) * (Number(factor) || 1))
  const ratio = scale / (view?.scale ?? 1)
  const x = anchor?.x ?? 0
  const y = anchor?.y ?? 0
  return {
    x: x - (x - (view?.x ?? 0)) * ratio,
    y: y - (y - (view?.y ?? 0)) * ratio,
    scale
  }
}

/** Ctrl/⌘ + 滚轮：向上放大、向下缩小，指数变化让高分辨率触控板也顺滑。 */
export function wheelCanvasZoomFactor(deltaY) {
  const value = Number(deltaY)
  if (!Number.isFinite(value) || value === 0) return 1
  return Math.exp(-value * 0.0015)
}

/** 自动适配模式：contain 整页居中；cover 铺满并左上对齐；width 只按宽度铺满。 */
export const CANVAS_FIT_MODES = ['contain', 'cover', 'width']

/** 画布四周与视口的最大可容忍误差（像素），吸收缩放后的浮点舍入。 */
export const CANVAS_FILL_TOLERANCE = 1

/**
 * 判断当前视图里画布是否覆盖整个视口。
 *
 * 这里检查的是页面矩形的四条边，而不是内容对象：只要任意一边仍露出舞台底色，
 * 就说明当前只是 contain、缩小或平移后的视图，需要提示用户铺满窗口。
 */
export function canvasViewFillsViewport(options) {
  const viewportWidth = Number(options?.viewportWidth)
  const viewportHeight = Number(options?.viewportHeight)
  const contentWidth = Number(options?.contentWidth)
  const contentHeight = Number(options?.contentHeight)
  const x = Number(options?.view?.x)
  const y = Number(options?.view?.y)
  const scale = Number(options?.view?.scale)
  if (
    !(viewportWidth > 0) || !(viewportHeight > 0) ||
    !(contentWidth > 0) || !(contentHeight > 0) ||
    !Number.isFinite(x) || !Number.isFinite(y) ||
    !(scale > 0) || !Number.isFinite(scale)
  ) {
    return false
  }
  const tolerance = CANVAS_FILL_TOLERANCE
  return (
    x <= tolerance &&
    y <= tolerance &&
    x + contentWidth * scale >= viewportWidth - tolerance &&
    y + contentHeight * scale >= viewportHeight - tolerance
  )
}

/**
 * 把 contentWidth×contentHeight 的页面适配到视口，返回 zoomLayer 的 `{ x, y, scale }`。
 * - contain：整页可见，`gap` 是四周合计留白（保持原有 32px 行为），结果居中；
 * - cover：取长短边较大的一档铺满两个方向，从左上对齐，超出部分由宿主平移查看；
 * - width：只按宽度铺满，从左上对齐。
 * 纯函数，与 DOM/Leafer 无关；CanvasSurface 只负责把结果写回 zoomLayer。
 */
export function fitCanvasView(options) {
  const viewportWidth = Number(options?.viewportWidth)
  const viewportHeight = Number(options?.viewportHeight)
  const contentWidth = Number(options?.contentWidth)
  const contentHeight = Number(options?.contentHeight)
  if (!(viewportWidth > 0) || !(viewportHeight > 0) || !(contentWidth > 0) || !(contentHeight > 0)) {
    return { x: 0, y: 0, scale: 1 }
  }
  const mode = CANVAS_FIT_MODES.includes(options?.mode) ? options.mode : 'contain'
  if (mode !== 'contain') {
    const scale =
      mode === 'cover'
        ? Math.max(viewportWidth / contentWidth, viewportHeight / contentHeight)
        : viewportWidth / contentWidth
    return { x: 0, y: 0, scale }
  }
  const gap = Number.isFinite(Number(options?.gap)) ? Number(options.gap) : 32
  const scale = Math.min(
    (viewportWidth - gap) / contentWidth,
    (viewportHeight - gap) / contentHeight
  )
  return {
    x: (viewportWidth - contentWidth * scale) / 2,
    y: (viewportHeight - contentHeight * scale) / 2,
    scale
  }
}

/**
 * 把世界坐标里的一个矩形聚焦到视口中央，供「聚焦选中对象」使用。
 *
 * 返回值与 fitCanvasView 同形，直接写回 zoomLayer。选中框很小时最多放大到 maxScale
 * （默认 2 倍），避免一颗 16px 图元占满整屏；尺寸超出可用视口时仍保留最小缩放，
 * 不把用户锁进无法继续缩小的状态。gap 是四周合计留白。
 */
export function focusCanvasView(options) {
  const viewportWidth = Number(options?.viewportWidth)
  const viewportHeight = Number(options?.viewportHeight)
  const bounds = options?.bounds
  const x = Number(bounds?.x)
  const y = Number(bounds?.y)
  const width = Number(bounds?.width)
  const height = Number(bounds?.height)
  if (!(viewportWidth > 0) || !(viewportHeight > 0) || !Number.isFinite(x) || !Number.isFinite(y) || !(width > 0) || !(height > 0)) {
    return { x: 0, y: 0, scale: 1 }
  }
  const gap = Number.isFinite(Number(options?.gap)) ? Math.max(0, Number(options.gap)) : 48
  const requestedScale = Number(options?.scale)
  /** 保持现有缩放（整页适应视图下聚光只平移不放大）。 */
  if (options?.keepScale === true && requestedScale > 0 && Number.isFinite(requestedScale)) {
    const scale = clampCanvasZoom(requestedScale)
    return {
      x: (viewportWidth - width * scale) / 2 - x * scale,
      y: (viewportHeight - height * scale) / 2 - y * scale,
      scale
    }
  }
  const requestedMax = Number(options?.maxScale)
  const maxScale = Number.isFinite(requestedMax)
    ? Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, requestedMax))
    : 2
  const availableWidth = Math.max(1, viewportWidth - gap)
  const availableHeight = Math.max(1, viewportHeight - gap)
  const scale = clampCanvasZoom(Math.min(maxScale, availableWidth / width, availableHeight / height))
  return {
    x: (viewportWidth - width * scale) / 2 - x * scale,
    y: (viewportHeight - height * scale) / 2 - y * scale,
    scale
  }
}
