export const HTML_SYMBOL_BASE_STYLE: string
export const HTML_SYMBOL_RUNTIME_VARIABLES: string[]
export const HTML_SYMBOL_RUNTIME_DEFAULTS: Readonly<Record<string, unknown>>
export const HTML_SYMBOL_SAMPLE_VALUES: Readonly<Record<string, unknown>>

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

/** 静态快照路径保留脚本吗？不——这是实时文档专用的清洗，仅保留内联 <script>。 */
export function sanitizeHtmlSymbolLive(source: string): {
  html: string
  scripts: number
  externalScripts: number
}

/** 实时图元文档的 CSP：默认只放行内联脚本/样式与 data:/blob: 资源。 */
export const HTML_LIVE_CSP: string
export const HTML_LIVE_BASE_STYLE: string
/** 宿主 → 图元的消息通道名。 */
export const HTML_LIVE_MESSAGE: string
/** 图元 → 宿主的消息通道名。 */
export const HTML_LIVE_REPLY: string
/** 注入到实时文档里的桥接脚本（scada.onMessage / emit / latest / ready）。 */
export function htmlLiveBridgeScript(): string

/** 源码 → 可直接塞进 <iframe srcdoc> 的完整文档（保留 <script>，其余仍走白名单）。 */
export function htmlLiveDocument(input: {
  html: string
  width?: number
  height?: number
  palette?: Record<string, string>
  /**
   * 宿主提供的可信运行时脚本。仅这些 URL 的 origin 会追加到 script-src；
   * 作者源码中的普通外链脚本仍被丢弃。
   */
  runtimeScripts?: string[]
}): {
  document: string
  scripts: number
  externalScripts: number
  externalScript: boolean
  truncated: boolean
}
