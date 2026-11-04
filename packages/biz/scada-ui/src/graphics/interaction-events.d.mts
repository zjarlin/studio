import type { CanvasEventType } from '../../../../common/canvas-kernel/src/events/event-map.d.mts'
import type { EventPayload } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import type { DrawingScene } from './scene.mjs'

export function createDrawingInteractionEvents(options: {
  dispatch(type: CanvasEventType, nodeId: string, value?: unknown): void
  schedule?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>
  cancel?: (timer: ReturnType<typeof setTimeout>) => void
}): {
  configure(active: boolean, scene: DrawingScene | undefined): void
  pointer(payload: EventPayload): void
  keydown(event: KeyboardEvent): boolean
  keyup(event: KeyboardEvent): boolean
  releaseAll(): void
  dispose(): void
}
