import type { ScadaResource } from '@scada-host/workspace/view-store'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

export function drawingPreviewSvg(
    document: DrawingScene,
    assets?: ScadaResource[],
    plugins?: CanvasPlugin[]
): string
