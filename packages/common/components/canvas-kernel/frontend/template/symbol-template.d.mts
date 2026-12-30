import type { SymbolPart } from '../catalog/catalog.d.mts'

/** 模板可见的变量：图元 props、绑定读数或调试值。 */
export type SymbolTemplateScope = Record<string, unknown>

export interface CompiledSymbolTemplate {
  source: string
  root: unknown
}

export interface SymbolTemplateSize {
  width?: number
  height?: number
}

/** 编译或求值失败时带行列，编辑器可直接定位。 */
export class SymbolTemplateError extends Error {
  line: number
  column: number
  detail: string
}

export function compileSymbolTemplate(source: string): CompiledSymbolTemplate
export function renderSymbolTemplate(source: string, scope?: SymbolTemplateScope): SymbolPart[]
export function renderSymbolParts(compiled: CompiledSymbolTemplate, scope?: SymbolTemplateScope): SymbolPart[]
export function symbolTemplateSvg(parts: SymbolPart[], size?: SymbolTemplateSize & { state?: string; theme?: string }): string
export interface SymbolTemplateVariable {
  name: string
  /** 每个使用点的源码偏移，供编辑器定位。 */
  usages: number[]
}
export function symbolTemplateVariables(compiled: CompiledSymbolTemplate): SymbolTemplateVariable[]
/** 模板里 `ctx.标识` 引用的运行态变量/函数名（去重、按出现顺序）。 */
export function symbolTemplateContextRefs(compiled: CompiledSymbolTemplate): string[]

export interface SymbolTemplateDefinitionInput {
  code: string
  name?: string
  category?: string
  width?: number
  height?: number
  /** 默认变量；决定图库缩略图与静态 parts。 */
  defaults?: SymbolTemplateScope
  template: string
  ports?: import('../catalog/catalog.d.mts').SymbolPort[]
  signals?: string[]
}

export function symbolFromTemplate(input: SymbolTemplateDefinitionInput): import('../catalog/catalog.d.mts').SymbolDefinition
