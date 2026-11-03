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
