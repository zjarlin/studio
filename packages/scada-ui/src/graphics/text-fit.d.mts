import type { ShapeTextOverflow, ShapeTextWrap } from './scene.mjs'

export interface ShapeTextFitOptions {
  width?: number
  height?: number
  fontSize?: number
  minFontSize?: number
  overflow?: ShapeTextOverflow
  wrap?: ShapeTextWrap
  autoFit?: boolean
  measure?: (text: string, fontSize: number) => number
}
export interface ShapeTextFit {
  text: string
  fontSize: number
  overflow: ShapeTextOverflow
  wrap: ShapeTextWrap
  lineCount: number
  truncated: boolean
}
export function estimateTextWidth(text: string, fontSize: number): number
export function fitShapeText(text: unknown, options?: ShapeTextFitOptions): ShapeTextFit
export function visibleLineCount(height: number, fontSize: number): number
export const TEXT_OVERFLOWS: ShapeTextOverflow[]
export const TEXT_WRAPS: ShapeTextWrap[]
export const ELLIPSIS: string
