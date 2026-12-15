/**
 * 规则动作的消息渲染：变量模板或 TypeScript 回调。
 *
 * - `TEMPLATE`（默认）：`${变量}` 插值，复杂表达式写不了；
 * - `SCRIPT`：作者在界面 Monaco 里写一段 TypeScript，模块必须
 *   `export default (datas) => string` 或 `export function render(datas) {}`。
 *
 * ## 执行边界
 *
 * TS 回调在规则引擎所在进程里执行，能访问到的全局对象与宿主相同；这与
 * `iot-driver` 的运行时驱动同一信任模型，面向受信运维/规则作者，不是沙箱。
 * 如果将来要接非受信作者，必须换成 Worker / isolate，不能靠这里的包装函数假装安全。
 *
 * 编译使用 Bun.Transpiler + `data:` URL import：与驱动源码一致，支持 import
 * 与顶层 await，且走运行时模块缓存。源码只存在本进程内存，不写日志。
 */
import type { EvaluationContext } from './rule-evaluator.ts'
import { renderTemplate } from './rule-template.ts'

/** 界面上 Monaco 的 `RuleMessageDatas` 与这里保持同形。 */
export interface RuleMessageDatas {
  /** 本次命中的根对象编号 / 名称。 */
  readonly rootObjectId: string
  readonly rootObjectName: string
  /** 规则身份。 */
  readonly ruleCode: string
  readonly ruleName: string
  /** 本次求值的全部事实码（`device.telemetry.xxx` 等）。 */
  readonly facts: Readonly<Record<string, unknown>>
  /** 兼容模板口径：facts 同时展开到顶层，`datas['device.telemetry.temperature']` 也可读。 */
  readonly [key: string]: unknown
}

export interface RuleMessageResult {
  readonly text: string
  /** TS 回调失败时的原因；调用方据此在动作回执里留痕，同时使用模板回退。 */
  readonly scriptError?: string
}

const MAX_SCRIPT_LENGTH = 20_000
const MODULE_CACHE_LIMIT = 128
const moduleCache = new Map<string, Promise<Record<string, unknown>>>()

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 构造 Monaco 类型声明与运行时共用的 datas 形状。 */
export function ruleMessageDatasOf(
  context: Pick<EvaluationContext, 'rootObjectId' | 'rootObjectName'>,
  facts: Readonly<Record<string, unknown>>,
  rule: { readonly ruleCode: string; readonly ruleName: string },
): RuleMessageDatas {
  return {
    ...facts,
    facts,
    rootObjectId: context.rootObjectId,
    rootObjectName: context.rootObjectName,
    ruleCode: rule.ruleCode,
    ruleName: rule.ruleName,
    value: facts.value ?? null,
    matchedCount: finiteNumber(facts.matchedCount),
    totalCount: finiteNumber(facts.totalCount),
    matchRatio: finiteNumber(facts.matchRatio),
  }
}

/**
 * 保存前校验：只编译、不执行。
 *
 * 扫描 ESM 导出保证作者写了 `default` 或 `render`；真正的运行期错误
 * （比如 `datas.foo.bar`）留到执行时回退模板并在动作回执里说明。
 */
export function validateMessageScript(source: unknown): string | null {
  if (typeof source !== 'string' || source.trim() === '') return 'TypeScript 回调不能为空'
  const text = source.trim()
  if (text.length > MAX_SCRIPT_LENGTH) {
    return `TypeScript 回调不能超过 ${MAX_SCRIPT_LENGTH} 字符`
  }
  try {
    const transpiler = new Bun.Transpiler({ loader: 'ts' })
    transpiler.transformSync(text)
    const scan = transpiler.scan(text)
    if (!scan.exports.includes('default') && !scan.exports.includes('render')) {
      return 'TypeScript 回调必须 export default 一个函数，或 export function render(datas)'
    }
    return null
  } catch (error) {
    return `TypeScript 回调编译失败：${errorMessage(error)}`
  }
}

function loadScriptModule(source: string): Promise<Record<string, unknown>> {
  const cached = moduleCache.get(source)
  if (cached !== undefined) return cached
  const compiled = new Bun.Transpiler({ loader: 'ts' }).transformSync(source.trim())
  const url = `data:text/javascript;base64,${Buffer.from(compiled, 'utf8').toString('base64')}`
  const loading = import(url) as Promise<Record<string, unknown>>
  moduleCache.set(source, loading)
  // 源文件改一次就是一个新 key；限长避免草稿反复编辑导致内存只增不减。
  if (moduleCache.size > MODULE_CACHE_LIMIT) {
    const oldest = moduleCache.keys().next().value
    if (oldest !== undefined) moduleCache.delete(oldest)
  }
  loading.catch(() => moduleCache.delete(source))
  return loading
}

async function runMessageScript(source: string, datas: RuleMessageDatas): Promise<string> {
  const module = await loadScriptModule(source)
  const renderer = typeof module.default === 'function'
    ? module.default
    : typeof module.render === 'function' ? module.render : null
  if (renderer === null) {
    throw new Error('TypeScript 回调必须 export default 一个函数，或 export function render(datas)')
  }
  const result = await (renderer as (value: RuleMessageDatas) => unknown)(datas)
  return result === null || result === undefined ? '' : String(result)
}

/**
 * 渲染一个动作的消息文本。
 *
 * SCRIPT 模式失败或返回空串时回退到 `messageTemplate`；不会让一条规则因为
 * 文案脚本写错而完全失去告警/弹窗。错误原因随 `scriptError` 返回给动作回执。
 */
export async function renderActionMessage(
  params: Readonly<Record<string, unknown>> | undefined,
  context: Pick<EvaluationContext, 'rootObjectId' | 'rootObjectName'>,
  facts: Readonly<Record<string, unknown>>,
  rule: { readonly ruleCode: string; readonly ruleName: string },
): Promise<RuleMessageResult> {
  const fallback = () => renderTemplate(params?.messageTemplate, context, facts, rule)
  if (params?.messageMode !== 'SCRIPT') return { text: fallback() }
  const source = typeof params.messageScript === 'string' ? params.messageScript : ''
  if (source.trim() === '') {
    return { text: fallback(), scriptError: 'TypeScript 回调为空，已回退模板' }
  }
  try {
    const text = await runMessageScript(source, ruleMessageDatasOf(context, facts, rule))
    return text.trim() === ''
      ? { text: fallback(), scriptError: 'TypeScript 回调返回空文本，已回退模板' }
      : { text }
  } catch (error) {
    return { text: fallback(), scriptError: `TypeScript 回调执行失败，已回退模板：${errorMessage(error)}` }
  }
}
