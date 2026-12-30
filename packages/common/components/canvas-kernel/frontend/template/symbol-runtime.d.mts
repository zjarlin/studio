import type { SymbolPart } from '../plugin/types.d.mts'
import type { PropertyContribution } from '../plugin/types.d.mts'

interface SymbolParameters {
  parameters?: Array<{ name: string; type: 'number' | 'string' | 'boolean'; value: unknown }>
  /** 参数的面板元数据（中文标签等），按 `key` 对应参数 `name`。 */
  properties?: Array<{
    key: string
    label?: string
    kind?: 'text' | 'number' | 'select' | 'color' | 'boolean' | 'binding' | 'list' | 'id' | 'json'
    default?: unknown
  }>
}

export interface TemplateSymbol {
  parts: SymbolPart[]
  template?: SymbolParameters & { source: string }
  /**
   * HTML 图元：源码 + 参数默认值；与 template 二选一。
   * `vueSource` / `sourcePackage` 是「活体 Vue 源」的两种形态——单文件 Vue 与多文件
   * 源码包；多文件图元的 `source` 可能是空串，因此判断实时渲染不能只看 `source`。
   */
  html?: SymbolParameters & {
    source: string
    script?: string
    vueSource?: string
    sourcePackage?: unknown
  }
}

export function templateScope(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>
): Record<string, unknown>

export const RUNTIME_SCOPE_KEYS: string[]

/** 模板里 `ctx.标识` 的引用名；没有则返回空数组。 */
export function templateContextRefs(symbol: TemplateSymbol | undefined): string[]

export function resolveSymbolParts(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>,
  runtime?: Record<string, unknown>
): { parts: SymbolPart[]; failed: boolean }

export function isHtmlSymbol(symbol: TemplateSymbol | undefined): boolean

/** 源码里有没有 <script>：决定运行态走静态快照还是实时沙箱 iframe。 */
export function hasHtmlScript(symbol: TemplateSymbol | undefined): boolean

/** 有没有活体 Vue 源（`vueSource` 或 `sourcePackage`）：画布据此决定是否挂实时 iframe。 */
export function isLiveVueSymbol(symbol: TemplateSymbol | undefined): boolean

export function resolveSymbolHtml(
  symbol: TemplateSymbol | undefined,
  config?: Record<string, unknown>,
  runtime?: Record<string, unknown>,
  options?: { keepScripts?: boolean }
): {
  html: string
  failed: boolean
  scripts?: number
  externalScripts?: number
}

export function templateProperties(symbol: TemplateSymbol | undefined): PropertyContribution[]
