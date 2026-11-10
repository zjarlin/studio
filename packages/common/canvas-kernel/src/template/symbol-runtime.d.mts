import type { SymbolPart } from '../plugin/types.d.mts'
import type { PropertyContribution } from '../plugin/types.d.mts'

interface SymbolParameters {
  parameters?: Array<{ name: string; type: 'number' | 'string' | 'boolean'; value: unknown }>
}

export interface TemplateSymbol {
  parts: SymbolPart[]
  template?: SymbolParameters & { source: string }
  /** HTML 图元：源码 + 参数默认值；与 template 二选一。 */
  html?: SymbolParameters & { source: string; script?: string }
}

export function templateScope(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>
): Record<string, unknown>

export const RUNTIME_SCOPE_KEYS: string[]

export function resolveSymbolParts(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>,
  runtime?: Record<string, unknown>
): { parts: SymbolPart[]; failed: boolean }

export function isHtmlSymbol(symbol: TemplateSymbol | undefined): boolean

export function resolveSymbolHtml(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>,
  runtime?: Record<string, unknown>
): { html: string; failed: boolean }

export function templateProperties(symbol: TemplateSymbol | undefined): PropertyContribution[]
