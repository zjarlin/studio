import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { DataflowResult } from './engine.mjs'
export function dataflowPresentation(
    scene: DrawingScene,
    result: DataflowResult,
    statusText: (status: string) => string
): DrawingScene
