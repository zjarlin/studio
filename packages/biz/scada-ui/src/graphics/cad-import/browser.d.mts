import type { CadInspection, CadImportResult } from './index.mjs'
export function readCadFile(file: File, signal?: AbortSignal): Promise<{ source: string; filename: string; inspection: CadInspection }>
export function previewCadFile(source: string, layers: string[], signal?: AbortSignal): Promise<CadImportResult>
