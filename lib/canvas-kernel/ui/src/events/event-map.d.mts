export type ScadaEventType =
  | 'LOAD'
  | 'CLICK'
  | 'DOUBLE_CLICK'
  | 'POINTER_DOWN'
  | 'POINTER_UP'
  | 'CHANGE'
  | 'ENTER'
  | 'LEAVE'
  | 'TIMER'

export const SCADA_EVENT_TYPES: ScadaEventType[]
export const NATIVE_EVENT_TYPES: string[]
export function toScadaEvent(nativeType: string): ScadaEventType | null
