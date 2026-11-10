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
export interface SymbolTemplateParameter {
  name: string
  type: 'number' | 'string' | 'boolean'
  value: number | string | boolean
}

/** 图元模板：源码 + 参数默认值。画布按节点 config 覆盖参数后重新求值。 */
export interface SymbolTemplate {
  source: string
  parameters: SymbolTemplateParameter[]
}

export interface SymbolHtml {
  source: string
  parameters: SymbolTemplateParameter[]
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
  /** SVG 模板：求值成 parts，与 html 二选一。 */
  template?: SymbolTemplate
  /** HTML 图元：排版后截快照绘制，与 template 二选一。 */
  html?: SymbolHtml
}
export type SymbolState = 'idle' | 'running' | 'alarm' | 'offline'
export const INDUSTRIAL_SYMBOLS: SymbolDefinition[]
export const SYMBOL_CATEGORIES: string[]
export const SYMBOL_STATES: SymbolState[]
export function symbolPalette(state?: SymbolState, theme?: import("../theme/canvas-theme.d.mts").CanvasTheme): Record<string, string>
export function findSymbol(code: string, catalog?: SymbolDefinition[]): SymbolDefinition
export function validateSymbolDefinition(value: unknown): SymbolDefinition
