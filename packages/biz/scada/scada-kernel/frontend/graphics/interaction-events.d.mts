import type { CanvasEventType } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'
import type { EventPayload } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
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
