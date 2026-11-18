import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { ScadaResource } from '@scada-host/workspace/view-store.ts'
import type { CanvasPlugin } from '@canvas-kernel/plugin/types.d.mts'

export function drawingPreviewSvg(
  document: DrawingScene,
  assets?: ScadaResource[],
  plugins?: CanvasPlugin[]
): string
