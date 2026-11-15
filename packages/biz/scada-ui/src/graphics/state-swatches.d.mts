import type { SymbolState } from './catalog.mjs'
import type { CanvasTheme } from '../../../../common/canvas-kernel/src/theme/canvas-theme.d.mts'
export interface StateSwatch {
  state: SymbolState
  /** 该状态下的强调色，与画布渲染取同一份值。 */
  color: string
}
export function stateSwatches(theme?: CanvasTheme): StateSwatch[]
