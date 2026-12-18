// 实验 API 尚未进入 TypeScript 的 lib.dom；类型只在原生能力边界补齐。
export interface DrawableCanvas extends HTMLCanvasElement {
  requestPaint?: () => void
  updateElementGeometry?: (element: Element, options: { canvasTransform: DOMMatrix }) => void
}

export interface DrawableContext extends CanvasRenderingContext2D {
  drawElementImage?: (
    element: Element,
    x: number,
    y: number,
    width: number,
    height: number
  ) => DOMMatrix | void
}

// 三项缺一不可：旧 Chromium 即使能画，也可能不能同步命中几何。
export function supportsDrawableDom(canvas: DrawableCanvas, context: DrawableContext | null) {
  return (
    typeof context?.drawElementImage === 'function' &&
    typeof canvas.requestPaint === 'function' &&
    typeof canvas.updateElementGeometry === 'function'
  )
}

export interface DrawableItem {
  element: HTMLElement
  x: number
  y: number
  scale: number
  scaleX?: number
  scaleY?: number
  rotation: number
  width: number
  height: number
}

export interface DrawableViewport {
  x: number
  y: number
  scale: number
}

// 调用方只能在 paint 事件里进入；显式目标尺寸使 DPR 不依赖原生捕获默认尺寸。
export function paintDrawableItems(
  canvas: DrawableCanvas,
  context: DrawableContext,
  items: DrawableItem[],
  viewport: DrawableViewport
) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (!width || !height) {
    return
  }
  const ratioX = canvas.width / width
  const ratioY = canvas.height / height
  context.resetTransform()
  context.clearRect(0, 0, canvas.width, canvas.height)
  for (const item of items) {
    context.save()
    try {
      context.scale(ratioX, ratioY)
      context.translate(viewport.x, viewport.y)
      context.scale(viewport.scale, viewport.scale)
      context.translate(item.x, item.y)
      context.rotate((item.rotation * Math.PI) / 180)
      context.scale(item.scaleX ?? item.scale, item.scaleY ?? item.scale)
      const transform = context.drawElementImage!(item.element, 0, 0, item.width, item.height)
      // 154–156 返回矩阵并需要显式更新；新版本返回 void 并自动同步。
      if (transform) {
        canvas.updateElementGeometry!(item.element, {
          canvasTransform: transform
        })
      }
    } finally {
      context.restore()
    }
  }
}
