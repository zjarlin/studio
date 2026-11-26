import type { SymbolState } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { CanvasTheme } from '@zjarlin/canvas-kernel/theme/canvas-theme'
export interface StateSwatch {
    state: SymbolState
    /** 该状态下的强调色，与画布渲染取同一份值。 */
    color: string
}
export function stateSwatches(theme?: CanvasTheme): StateSwatch[]
