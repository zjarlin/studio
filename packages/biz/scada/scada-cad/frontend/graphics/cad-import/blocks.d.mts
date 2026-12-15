import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CadSheet } from './index.mjs'

/** Worker 边界只需要图元的最小几何字段：不要把 Vue 组件或图片部件传进来。 */
export interface CadCatalogSymbol {
    code: string
    width: number
    height: number
    ports: Array<{ id: string; x: number; y: number; direction?: string; medium?: string }>
}

export interface CadSymbolPart {
    id: string
    d: string
    fill: string
    stroke: string
    strokeWidth: number
}

export interface CadSymbolDefinition extends CadCatalogSymbol {
    name: string
    category: string
    parts: CadSymbolPart[]
    signals: string[]
    equipmentType?: string
}

export interface CadRecognitionCandidate {
    tag: string
    name: string
    code: string
    fallbackCode: string
}

export interface CadGraphicsSheet {
    sheet: CadSheet
    scene: DrawingScene
    /** 设备位号 → 设备族的识别候选；AI 复核与人工改映射都用这张表。 */
    candidates: CadRecognitionCandidate[]
}

export interface CadGraphicsOptions {
    catalog?: CadCatalogSymbol[]
    sheetIds?: string[]
    /** 位号覆盖：{ 'P0101A': 'dosing-pump' }。 */
    tagOverrides?: Record<string, string>
    /** 块名覆盖：{ '球阀': 'custom_cad_ball_valve' }。 */
    blockOverrides?: Record<string, string>
    /** 只转换这些顶层图层的实体；缺省表示全部。 */
    layers?: string[]
    width?: number
    height?: number
}

export interface CadGraphicsResult {
    symbols: CadSymbolDefinition[]
    sheets: CadGraphicsSheet[]
    warnings: string[]
}

export const CAD_BLOCK_SYMBOLS: Record<string, {
    code: string
    name: string
    category: string
    equipmentType: string
    kind: string
}>
export const CAD_EXCLUDED_BLOCKS: Set<string>
export { EQUIPMENT_CODES } from './equipment-codes.mjs'
export const CAD_SCENE_WIDTH: number
export const CAD_SCENE_HEIGHT: number

export function cadDefinitionFromBlock(
    parsed: { blocks?: Record<string, unknown> },
    blockName: string,
    meta: { code: string; name: string; category: string; equipmentType?: string }
): CadSymbolDefinition | null
export function buildCadSymbolDefinitions(
    parsed: { blocks?: Record<string, unknown> },
    existingCodes?: Set<string>
): CadSymbolDefinition[]
export function equipmentCodeFor(prefix: string, name: string): string
export function buildCadGraphics(source: string, options?: CadGraphicsOptions): CadGraphicsResult
export function recognitionCandidatesOf(graphics: CadGraphicsResult): Array<{
    tag: string
    name: string
    code: string
}>
