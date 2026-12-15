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
export interface CadBounds { minX: number; maxX: number; minY: number; maxY: number }
export interface CadSheet extends CadBounds {
    id: string
    name: string
    title: string
    number: string
    /** 框内线段与文字数量：用于默认选中内容最多的一张图幅。 */
    entityCount: number
}
export interface CadInspection { layers: CadLayer[]; units: CadUnits; warnings: string[]; sheets: CadSheet[] }
export interface CadImportResult extends CadInspection {
    document: DrawingScene
    sources: Record<string, CadSource>
    transform: { scale: number; originX: number; originY: number; padding: number; flipY: boolean }
}
export function validateCadFile(file: { name: string; size: number }): void
export function inspectDxf(text: string): CadInspection
export function collectDxfItems(text: string, options?: { layers?: string[]; maxObjects?: number; viewport?: CadBounds }): { items: unknown[]; layers: CadLayer[]; units: CadUnits; warnings: string[] }
export function importDxf(text: string, options?: { layers?: string[]; width?: number; height?: number; viewport?: CadBounds }): CadImportResult
