import type { ScadaResource } from '@scada-host/workspace/view-store'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin/types'

export function drawingPreviewSvg(
    document: DrawingScene,
    assets?: ScadaResource[],
    plugins?: CanvasPlugin[]
): string
