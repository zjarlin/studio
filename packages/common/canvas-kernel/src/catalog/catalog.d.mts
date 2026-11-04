export interface SymbolPart {
  id: string
  image?: string
  d?: string
  text?: string
  x?: number
  y?: number
  fontSize?: number
  width?: number
  height?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
}
export interface SymbolPort {
  id: string
  x: number
  y: number
}
export interface SymbolDefinition {
  code: string
  name?: string
  category: string
  width: number
  height: number
  parts: SymbolPart[]
  ports: SymbolPort[]
  signals: string[]
}
export type SymbolState = 'idle' | 'running' | 'alarm' | 'offline'
export const INDUSTRIAL_SYMBOLS: SymbolDefinition[]
export const SYMBOL_CATEGORIES: string[]
export const SYMBOL_STATES: SymbolState[]
export function symbolPalette(state?: SymbolState, theme?: import("../theme/canvas-theme.d.mts").CanvasTheme): Record<string, string>
export function findSymbol(code: string, catalog?: SymbolDefinition[]): SymbolDefinition
export function validateSymbolDefinition(value: unknown): SymbolDefinition
