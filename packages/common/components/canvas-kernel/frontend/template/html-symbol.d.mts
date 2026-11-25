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

/** 桌面设计视口：整段网页固定按这个尺寸排版，再整体缩进图元盒子。 */
export const HTML_SYMBOL_PAGE_VIEWPORT: Readonly<{ width: number; height: number }>
/** 「那张纸」的容器类名（快照 / 预览 / 运行态共用）。 */
export const HTML_SYMBOL_PAGE_CLASS: string
/** 包装标记属性名：`data-scada-page="1440x900"`。 */
export const HTML_SYMBOL_PAGE_ATTR: string

/**
 * 整页源码 → 设计视口尺寸；不是整页（缺文档外壳或没有宽度型 `@media`）返回 null。
 * 已经包装过的产物直接读 `data-scada-page` 标记。
 */
export function htmlSymbolPageOf(source: string): { width: number; height: number } | null

/** 设计视口 → 图元盒子的 contain 换算。 */
export function htmlSymbolPageFit(input: {
  boxW?: number
  boxH?: number
  pageW?: number
  pageH?: number
}): { scale: number; x: number; y: number }

/** 快照用：定位 + contain 缩放（带 `!important`）。非整页返回空串。 */
export function htmlSymbolPageStyle(html: string, width?: number, height?: number): string

/** 实时文档用：只定几何不缩放（缩放交给外层元素）。非整页返回空串。 */
export function htmlSymbolPageBaseStyle(html: string): string

/**
 * 实时 iframe 的视口：整页源码按 1440×900 真开框再缩进盒子，脚本里的
 * `matchMedia` / `innerWidth` 才与设计态一致。非整页返回 null。
 */
export function htmlSymbolLiveViewport(
  html: string,
  width: number,
  height: number
): { width: number; height: number; scale: number; x: number; y: number } | null
/** 整页源码（带宽度型 @media）的固定设计视口：1440×900。 */
export const HTML_SYMBOL_PAGE_VIEWPORT: Readonly<{ width: number; height: number }>
/** 整页排版容器的类名（`html/body/:root` 样式落在它上面）。 */
export const HTML_SYMBOL_PAGE_CLASS: string
/** 整页容器的标记属性名（`data-scada-page="1440x900"`）。 */
export const HTML_SYMBOL_PAGE_ATTR: string

/** 片段里声明的设计视口；不是整页片段返回 null。 */
export function htmlSymbolPageOf(html: string): { width: number; height: number } | null
/** 设计视口 → 图元盒子的等比 contain 适配（居中）。 */
export function htmlSymbolPageFit(input: {
  boxW: number
  boxH: number
  pageW: number
  pageH: number
}): { scale: number; x: number; y: number }
/** 整页片段的 contain 适配样式；片段路径返回空串。 */
export function htmlSymbolPageStyle(html: string, width: number, height: number): string
/** 整页容器的基础几何（iframe 本身就是设计视口时用，缩放交给外层）；片段路径返回空串。 */
export function htmlSymbolPageBaseStyle(html: string): string
/**
 * 实时 iframe 的视口：整页源码返回设计视口与 contain 缩放，片段返回 null。
 *
 * 页面脚本里的 `matchMedia`/`innerWidth` 按 iframe 真实宽度求值，静态求值 CSS 管不到，
 * 所以整页源码的 iframe 必须真的按设计视口打开。
 */
export function htmlSymbolLiveViewport(
  html: string,
  width: number,
  height: number
): { width: number; height: number; scale: number; x: number; y: number } | null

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
/** invokeApi(code, JSON) → Promise<JSON|Blob>；saveFile(原Blob, 文件名, MIME?) → Promise<void>，票据单次有效。 */
/** exportFile(自生成Blob, UTF-8文件名, MIME?) → Promise<void>；16MiB单文件，4份/32MiB并发，宿主保存。 */
/** uploadApi(code, FormData, JSON变量?) → Promise<宿主upload原响应>；文件与字符串按原顺序保留。 */
export function htmlLiveBridgeScript(
  buildConfig?: Record<string, string | boolean>,
  storageSnapshot?: { local?: Record<string, string>; session?: Record<string, string> }
): string

/** 源码 → 可直接塞进 <iframe srcdoc> 的完整文档（保留 <script>，其余仍走白名单）。 */
/** 校验并规范化图元被动资源来源：只接受纯 http(s) origin，去重并按字典序返回。 */
export function htmlLiveResourceOrigins(input: unknown): string[]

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
  /** 宿主构建期公开配置；最终只注入源码真实引用且在固定白名单内的键。 */
  buildConfig?: Record<string, string | boolean | undefined>
  /** 父桥按租户、文档与图元命名空间裁剪后的同步只读存储快照。 */
  storageSnapshot?: { local?: Record<string, string>; session?: Record<string, string> }
  /**
   * 允许图元**被动加载**资源的纯 http(s) origin（图片、媒体）。
   *
   * 沙箱文档默认只放 `data:` / `blob:`，服务端头像与图表图片会被浏览器拦下；
   * 这里只放行宿主自己声明的来源，`connect-src` 仍为 `'none'`，
   * 与 `script-src` 的来源名单互不影响。非法条目直接抛错，不做静默降级。
   */
  resourceOrigins?: string[]
}): {
  document: string
  scripts: number
  externalScripts: number
  externalScript: boolean
  truncated: boolean
}
