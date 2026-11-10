export const HTML_SYMBOL_MAX_SOURCE: number
export const HTML_SYMBOL_BASE_STYLE: string
export const HTML_SYMBOL_RUNTIME_VARIABLES: string[]
export const HTML_SYMBOL_RUNTIME_DEFAULTS: Readonly<Record<string, unknown>>
export const HTML_SYMBOL_SAMPLE_VALUES: Readonly<Record<string, unknown>>

export class HtmlSymbolError extends Error {
  line: number
  column: number
  detail: string
}

export function htmlSymbolVariables(source: string): { name: string; usages: number[] }[]
export function renderHtmlSymbol(source: string, scope?: Record<string, unknown>): string
export function sanitizeHtmlSymbol(source: string): string

export function htmlSymbolSvgDocument(input: {
  html: string
  width?: number
  height?: number
  palette?: Record<string, string>
}): string

export function htmlSymbolDataUrl(input: {
  html: string
  width?: number
  height?: number
  palette?: Record<string, string>
}): string
