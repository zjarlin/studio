import type { SymbolPart } from '../catalog/catalog.d.mts'

/** 标准 SVG 图元：解析后的绘制部件与原始画布信息。 */
export interface SvgSymbolResult {
  parts: SymbolPart[]
  /** 忽略掉的近似处理（例如渐变只取首个色标），编辑器直接展示。 */
  warnings: string[]
  viewBox: { x: number; y: number; width: number; height: number }
  /** viewBox → 图元尺寸的等比缩放系数。 */
  scale: number
}

export declare const SVG_SYMBOL_PALETTE: string[]
export declare const SVG_SYMBOL_MAX_PARTS: number
export declare const SVG_SYMBOL_PROMPT: string

export declare class SvgSymbolError extends Error {
  line: number
  column: number
  detail: string
}

export declare function svgSymbolParts(source: string, size?: { width?: number; height?: number }): SvgSymbolResult
export declare function svgSourceFromParts(parts: SymbolPart[], size?: { width?: number; height?: number }): string
export declare function normalizeSource(source: string): string
export declare function stripFence(source: string): string
export declare function mapColor(value: string | undefined | null): string | undefined
export declare function readTransform(value: string | undefined): number[]
export declare function transformPath(d: string, matrix: number[]): string
