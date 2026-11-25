import type { SymbolPart } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'

export interface SvgSymbolImport {
    source: string
    category?: string
    width?: number
    height?: number
    ports?: { id: string; x: number; y: number }[]
    signals?: string[]
}

export interface SvgSymbolPreview {
    parts: SymbolPart[]
    warnings: string[]
    viewBox: { x: number; y: number; width: number; height: number }
    scale: number
}

export declare const SVG_SYMBOL_PROMPT: string
export declare function svgPreview(source: string, width?: number, height?: number): SvgSymbolPreview
export declare function symbolContentFromSvg(input: SvgSymbolImport): Record<string, unknown>
export declare function svgStateFromContent(content: unknown): { source: string }
