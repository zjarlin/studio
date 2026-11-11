export const HTML_SYMBOL_MAX_SOURCE: number
export const HTML_SYMBOL_BASE_STYLE: string
export const HTML_SYMBOL_RUNTIME_VARIABLES: string[]
export const HTML_SYMBOL_RUNTIME_DEFAULTS: Readonly<Record<string, unknown>>
export const HTML_SYMBOL_SAMPLE_VALUES: Readonly<Record<string, unknown>>
export const HTML_SYMBOL_MAX_SCRIPT: number

export class HtmlSymbolScriptError extends Error {
  line: number
  column: number
  detail: string
}

export function htmlSymbolScriptVariables(script: string): string[]
/** 取值脚本引擎：注入后图元脚本与项目脚本共用同一套语法。 */
export interface HtmlScriptEngine {
  name: string
  evaluate: (script: string, scope?: Record<string, unknown>) => Record<string, unknown>
  /** 脚本里由引擎判定的局部变量名（参数表据此排除派生变量）。 */
  locals?: (script: string) => string[]
}
/** 注入取值脚本引擎；传 null 恢复内置的行式解释。 */
export function setHtmlScriptEngine(engine: HtmlScriptEngine | null): void
/** 当前引擎名：'lines' 表示内置行式解释，其余为宿主注入的完整语法。 */
export function htmlScriptEngineName(): string
/** 脚本自己算出的变量名，供参数表排除。 */
export function htmlScriptLocalNames(script: string): string[]
export function evaluateHtmlSymbolScript(
  script: string,
  scope?: Record<string, unknown>
): Record<string, unknown>

export class HtmlSymbolError extends Error {
  line: number
  column: number
  detail: string
}

export const HTML_SYMBOL_ROOT_CLASS: string

/**
 * 整段 HTML 文档 → 图元片段（保留 head 里的 style 与 body 内容）。
 * 片段里只有一组 SVG 图形、却没有 `<svg>` 根元素时，会按包围盒补一个外壳；
 * `size` 只用于算不出包围盒时的兜底 viewBox。
 */
export function htmlSymbolFragment(source: string, size?: { width?: number; height?: number }): string

export function htmlSymbolVariables(source: string): { name: string; usages: number[] }[]
export function renderHtmlSymbol(
  source: string,
  scope?: Record<string, unknown>,
  size?: { width?: number; height?: number }
): string
export function sanitizeHtmlSymbol(
  source: string,
  size?: { width?: number; height?: number }
): string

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
