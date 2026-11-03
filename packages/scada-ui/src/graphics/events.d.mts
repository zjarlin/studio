import type { ScadaEventType, ScadaAction } from '../types/scada'

export interface DrawingEventBinding {
  event: ScadaEventType
  intervalMillis?: number
  reactionMillis?: number
  equivalentKey?: string
  actions: ScadaAction[]
}

export const SCADA_ACTION_TYPES: string[]
export function validateEventBindings(value: unknown): DrawingEventBinding[]
export function resolveDocumentActions(
  node: { eventBindings?: DrawingEventBinding[] } | undefined,
  eventType: ScadaEventType
): ScadaAction[]
