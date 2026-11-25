import type { CanvasEventType } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'
import type { DrawingReading } from './runtime.mjs'
import type { DrawingScene } from './scene.mjs'

export interface DrawingRuntimeEvents {
    configure(
        active: boolean,
        scene: DrawingScene | undefined,
        readings?: Record<string, DrawingReading>
    ): void
    updateReadings(active: boolean, readings: Record<string, DrawingReading>): void
    dispose(): void
}

export function createDrawingRuntimeEvents(options: {
    dispatch(type: CanvasEventType, nodeId: string, value?: unknown): void
    schedule?: (callback: () => void, interval: number) => ReturnType<typeof setInterval>
    cancel?: (timer: ReturnType<typeof setInterval>) => void
}): DrawingRuntimeEvents
