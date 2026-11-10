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
  /** 取值脚本：一行一个 `name = 表达式`，结果并入 HTML 渲染作用域。 */
  script?: string
}

/** 标准 SVG 图元：只保留源码，绘制仍用解析出的 parts。 */
export interface SymbolSvg {
  source: string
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
  /** 标准 SVG 来源（AI 生成入口），与 template / html 三选一。 */
  svg?: SymbolSvg
}
export type SymbolState = 'idle' | 'running' | 'alarm' | 'offline'
export const INDUSTRIAL_SYMBOLS: SymbolDefinition[]
export const SYMBOL_CATEGORIES: string[]
export const SYMBOL_STATES: SymbolState[]
export function symbolPalette(state?: SymbolState, theme?: import("../theme/canvas-theme.d.mts").CanvasTheme): Record<string, string>
export function findSymbol(code: string, catalog?: SymbolDefinition[]): SymbolDefinition
export function validateSymbolDefinition(value: unknown): SymbolDefinition
