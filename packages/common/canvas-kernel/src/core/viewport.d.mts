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
export function fitCanvasView(options: CanvasFitOptions): CanvasViewport
