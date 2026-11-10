// 图元草稿的共享类型：模板/HTML 两个编辑模式与宿主对话框共用一份，避免同名接口各写一份后互不兼容。
export interface SymbolDraftPart {
  id: string
  d?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  text?: string
  x?: number
  y?: number
  fontSize?: number
  image?: string
  width?: number
  height?: number
}

export interface SymbolTemplateParameter {
  name: string
  type: 'number' | 'string' | 'boolean'
  value: number | string | boolean
}

export interface SymbolDraft {
  code: string
  name: string
  category: string
  width: number
  height: number
  parts: SymbolDraftPart[]
  ports: { id: string; x: number; y: number }[]
  signals: string[]
  /** 模板源码；空串表示该图元不是模板生成的。 */
  template: string
  /** HTML 图元源码；与 template 二选一，空串表示不是 HTML 图元。 */
  html: string
  /** HTML 图元的取值脚本；一行一个 `name = 表达式`，结果并入 HTML 渲染作用域。 */
  script: string
  /** 标准 SVG 源码（AI 生成入口）；只用于再次编辑，绘制仍走 parts。 */
  svg: string
  parameters: SymbolTemplateParameter[]
}
