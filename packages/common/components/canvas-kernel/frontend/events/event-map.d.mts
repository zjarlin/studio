export type CanvasEventType =
  | 'LOAD'
  | 'CLICK'
  | 'DOUBLE_CLICK'
  | 'POINTER_DOWN'
  | 'POINTER_UP'
  | 'POINTER_HOLD'
  | 'CHANGE'
  | 'ENTER'
  | 'LEAVE'
  | 'TIMER'
  | 'COMPONENT_EVENT'

export const CANVAS_EVENT_TYPES: CanvasEventType[]
export const NATIVE_EVENT_TYPES: string[]
export function toCanvasEvent(nativeType: string): CanvasEventType | null
