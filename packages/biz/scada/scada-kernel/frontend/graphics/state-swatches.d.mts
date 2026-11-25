import type { SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import type { CanvasTheme } from '@studio/common/components/canvas-kernel/frontend/theme/canvas-theme.mjs'
export interface StateSwatch {
    state: SymbolState
    /** 该状态下的强调色，与画布渲染取同一份值。 */
    color: string
}
export function stateSwatches(theme?: CanvasTheme): StateSwatch[]
