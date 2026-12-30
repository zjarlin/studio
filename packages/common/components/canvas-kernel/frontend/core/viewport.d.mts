export interface CanvasViewport {
  x: number
  y: number
  scale: number
}

export interface CanvasPoint {
  x: number
  y: number
}

export const CANVAS_ZOOM_MIN: number
export const CANVAS_ZOOM_MAX: number

export function clampCanvasZoom(value: number): number
export function zoomCanvasAt(
  view: CanvasViewport | undefined,
  factor: number,
  anchor: CanvasPoint | undefined
): CanvasViewport
export function wheelCanvasZoomFactor(deltaY: number): number

export type CanvasFitMode = 'contain' | 'cover' | 'width'

export interface CanvasFitOptions {
  viewportWidth: number
  viewportHeight: number
  contentWidth: number
  contentHeight: number
  mode?: CanvasFitMode
  /** contain 模式下四周合计留白，默认 32。 */
  gap?: number
}

export const CANVAS_FIT_MODES: CanvasFitMode[]
export const CANVAS_FILL_TOLERANCE: number

export interface CanvasFillCheckOptions {
  viewportWidth: number
  viewportHeight: number
  contentWidth: number
  contentHeight: number
  view: CanvasViewport
}

export function canvasViewFillsViewport(options: CanvasFillCheckOptions): boolean
export function fitCanvasView(options: CanvasFitOptions): CanvasViewport

export interface CanvasFocusOptions {
  viewportWidth: number
  viewportHeight: number
  bounds: { x: number; y: number; width: number; height: number }
  /** 聚焦对象四周合计留白，默认 48。 */
  gap?: number
  /** 最大缩放倍数，默认 2。 */
  maxScale?: number
  /** 保持当前缩放，只平移把对象居中（整页适应视图下聚光用）。 */
  keepScale?: boolean
  /** `keepScale` 时的目标缩放；缺省沿用计算出的缩放。 */
  scale?: number
}

export function focusCanvasView(options: CanvasFocusOptions): CanvasViewport
