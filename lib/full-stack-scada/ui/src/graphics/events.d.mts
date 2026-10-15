import type { ScadaEventType } from '../../../../canvas-kernel/ui/src/events/event-map.d.mts'
import type { ScadaAction } from '../../../../canvas-kernel/ui/src/plugin/types.d.mts'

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
