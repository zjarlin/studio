import type { DrawingScene } from '../graphics/scene.mjs'
import type { ScadaResource } from './view-store'
import type { CanvasPlugin } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'

export function drawingPreviewSvg(
  document: DrawingScene,
  assets?: ScadaResource[],
  plugins?: CanvasPlugin[]
): string
