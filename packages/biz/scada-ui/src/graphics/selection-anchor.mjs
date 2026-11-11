// 浮动工具条的锚点换算：图元世界坐标 → 画布容器像素坐标。
// 与 ComponentLayer.vue 的 viewport 变换同一套公式，父层不必再猜缩放。

export const TOOLBAR_OFFSET = 10
export const TOOLBAR_HEIGHT = 36
// 还没量到真实尺寸时（首次渲染前）用的兜底宽度：够放下完整工具条，不再被裁。
export const DEFAULT_TOOLBAR_WIDTH = 440

/** 旋转后的包围盒：Leafer 的 Group 以自身左上角为原点旋转。 */
export function worldAabb(box) {
  const { x, y, width, height, scale = 1, rotation = 0 } = box
  const radians = (rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height]
  ].map(([px, py]) => ({
    x: x + (px * cos - py * sin) * scale,
    y: y + (px * sin + py * cos) * scale
  }))
  const xs = corners.map((point) => point.x)
  const ys = corners.map((point) => point.y)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys)
  }
}

/**
 * @param viewport 画布 zoomLayer 的 {x, y, scale}
 * @param box      图元世界坐标几何（含 scale/rotation）
 * @param stage    画布容器像素尺寸
 * @param size     工具条的实际像素尺寸；父层量到后传进来，否则用默认值夹取
 */
export function anchorFor(viewport, box, stage, size) {
  if (!viewport || !box || !stage) return undefined
  const width = size?.width || DEFAULT_TOOLBAR_WIDTH
  const height = size?.height || TOOLBAR_HEIGHT
  const { scale } = viewport
  const bounds = worldAabb(box)
  const left = viewport.x + bounds.left * scale
  const right = viewport.x + bounds.right * scale
  const top = viewport.y + bounds.top * scale
  const bottom = viewport.y + bounds.bottom * scale
  const center = (left + right) / 2
  const above = top - height - TOOLBAR_OFFSET
  // 上方放不下就翻到下方；两者都放不下时仍然放在容器内（顶部），保证始终可点。
  const placement = above < 0 ? 'below' : 'above'
  const y = placement === 'above' ? above : bottom + TOOLBAR_OFFSET
  const maxLeft = Math.max(0, stage.width - width)
  return {
    x: Math.min(maxLeft, Math.max(0, center - width / 2)),
    y: Math.min(Math.max(0, y), Math.max(0, stage.height - height)),
    placement,
    scale
  }
}
