// Leafer 原生事件到画布事件的单一映射。纯函数，不接触 DOM 或 Leafer 实例。

/** 画布可派发的事件集合。 */
export const CANVAS_EVENT_TYPES = [
  'LOAD',
  'CLICK',
  'DOUBLE_CLICK',
  'POINTER_DOWN',
  'POINTER_UP',
  'POINTER_HOLD',
  'CHANGE',
  'ENTER',
  'LEAVE',
  'TIMER'
]

/**
 * Leafer 原生事件名 → CanvasEventType。
 * CHANGE / LOAD / TIMER / POINTER_HOLD 由宿主主动派发，不在原生映射内，返回 null。
 */
export function toCanvasEvent(nativeType) {
  return (
    {
      tap: 'CLICK',
      click: 'CLICK',
      double_tap: 'DOUBLE_CLICK',
      double_click: 'DOUBLE_CLICK',
      dbltap: 'DOUBLE_CLICK',
      dblclick: 'DOUBLE_CLICK',
      'pointer.down': 'POINTER_DOWN',
      'pointer.up': 'POINTER_UP',
      'pointer.enter': 'ENTER',
      'pointer.leave': 'LEAVE',
      pointerdown: 'POINTER_DOWN',
      pointerup: 'POINTER_UP',
      pointerenter: 'ENTER',
      pointerleave: 'LEAVE'
    }[nativeType] ?? null
  )
}

/** 需要在内核挂载的原生事件名（与 toCanvasEvent 的键保持一致）。 */
export const NATIVE_EVENT_TYPES = [
  'tap',
  'double_tap',
  'pointer.down',
  'pointer.up',
  'pointer.enter',
  'pointer.leave'
]
