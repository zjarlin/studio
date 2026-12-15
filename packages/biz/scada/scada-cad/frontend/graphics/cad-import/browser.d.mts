import type { CadGraphicsOptions, CadGraphicsResult } from './blocks.mjs'
import type { CadBounds, CadInspection, CadImportResult } from './index.mjs'
export function readCadFile(file: File, signal?: AbortSignal): Promise<{ source: string; filename: string; inspection: CadInspection }>
export function previewCadFile(source: string, layers: string[], signal?: AbortSignal, viewport?: CadBounds): Promise<CadImportResult>
/** P&ID 图纸 → 图元组态场景；与 `previewCadFile` 的逐条几何导入并列。 */
export function cadGraphicsOf(source: string, options?: CadGraphicsOptions, signal?: AbortSignal): Promise<CadGraphicsResult>
