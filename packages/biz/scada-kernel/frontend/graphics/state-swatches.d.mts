import type { SymbolState } from '@canvas-kernel/catalog/catalog.mjs'
import type { CanvasTheme } from '@canvas-kernel/theme/canvas-theme.d.mts'
export interface StateSwatch {
  state: SymbolState
  /** 该状态下的强调色，与画布渲染取同一份值。 */
  color: string
}
export function stateSwatches(theme?: CanvasTheme): StateSwatch[]
