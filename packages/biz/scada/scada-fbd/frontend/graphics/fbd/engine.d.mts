import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
export interface DataPacket {
    status: 'good' | 'bad' | 'stale' | 'missing'
    value?: unknown
    quality?: string
    sampledAt?: number
}
export interface DataflowResult {
    blocks: Record<string, DataPacket>
    outputs: Record<string, Partial<Record<'value' | 'fillFraction' | 'state', DataPacket>>>
}
export function createDataflow(scene: DrawingScene): {
    run(readings?: Record<string, DrawingReading>, now?: number): Promise<DataflowResult>
}
