import type { SymbolPart } from '../plugin/types.d.mts'
import type { PropertyContribution } from '../plugin/types.d.mts'

export interface TemplateSymbol {
  parts: SymbolPart[]
  template?: {
    source: string
    parameters?: Array<{ name: string; type: 'number' | 'string' | 'boolean'; value: unknown }>
  }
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

export function templateProperties(symbol: TemplateSymbol | undefined): PropertyContribution[]
