import type { CanvasEventType } from '@zjarlin/canvas-kernel/events/event-map'
import type { EventPayload } from '@zjarlin/canvas-kernel/plugin/types'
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
