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
  'TIMER',
  // 源码图元组件 `emit(name, ...args)` 回传的自定义事件：`payload.event` 是组件声明的事件名，
  // 绑定里按事件名匹配。它不是指针事件，只是把组件自己的事件接进同一条动作通道。
  'COMPONENT_EVENT'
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
