import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs';
export const MAX_CAD_FILE_BYTES: number
export const MAX_DECODED_CAD_BYTES: number
export class CadImportError extends Error { code: string; constructor(code: string, message: string) }
export interface CadLayer { name: string; entityCount: number }
export interface CadUnits { code: number; name: string }
export interface CadSource {
    entityType: string
    handle: string | null
    layer: string
    blockPath: string[]
    original: Record<string, unknown>
    matrix: number[]
}
export interface CadInspection { layers: CadLayer[]; units: CadUnits; warnings: string[] }
export interface CadImportResult extends CadInspection {
    document: DrawingScene
    sources: Record<string, CadSource>
    transform: { scale: number; originX: number; originY: number; padding: number; flipY: boolean }
}
export function validateCadFile(file: { name: string; size: number }): void
export function inspectDxf(text: string): CadInspection
export function importDxf(text: string, options?: { layers?: string[]; width?: number; height?: number }): CadImportResult
