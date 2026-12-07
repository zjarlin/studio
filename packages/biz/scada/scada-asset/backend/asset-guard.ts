/**
 * 保存前的**引用完整性守卫**（Kotlin `ScadaReferenceGuard.kt`，约 110 行 + 环路检测）。
 *
 * 判据只有一句：**候选资产集合里不能有悬空引用，也不能有环**。任一条不满足就整批
 * 拒绝 —— 不写库、不记历史、不推进聚合修订。
 *
 * ## 为什么这里能直接用浏览器那份解释器
 *
 * Kotlin 侧的解释器是**另一个进程**里的 Node（`ScadaEvaluator` 走
 * `assemblyMapper` 序列化 + `runBlocking`），所以它写了一大段「桥接失败怎么办」：
 * 控制逻辑不可用时拒绝保存、识别不出语法错误时退化成循环检测。
 *
 * TS 侧同一份实现就在工作区里（`@zjarlin/scada-evaluator/assets.mjs` 的
 * `analyzeAssetGraph()`），**是前端运行期用的那一个文件**，不是复制品。于是：
 *
 * - 「与运行期同一份实现」这条从 Kotlin 的**承诺**变成了**事实**；
 * - 桥接失败那一整类分支不存在了 —— 没有 IPC、没有序列化、没有超时；
 * - `missing` 里的每一条都带 `code`/`name`/`message`，不必再从字符串里猜来源。
 *
 * 唯一的「异常」是**脚本语法错误**：`analyzeAssetGraph()` 对 `SCRIPT` 不吞异常
 * （`assets.mjs` 里那一句「脚本语法错误必须在保存前拒绝」），它把
 * `<名称>（<标识>）<解析器原文>` 抛出来。这里照 Kotlin 的处置识别它 —— 但不再需要
 * Kotlin 那个「消息里有没有『行第』『列』」的启发式，因为能抛的就只有这一处。
 *
 * ## 三个与 Kotlin 的差异，都是「更严」或「等价」
 *
 * | 项 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | 图元内容序列化 | `analysisShape()` 把 `SYMBOL.content` 投影成空（几 MB 的复合图元不过桥） | 同样投影：`{...asset, content: {}}`（解释器只用图元的 `code → id`） |
 * | 控制逻辑不可用 | 分析桥失败且 scope 里有 `CONTROL_LOGIC` → 拒绝 `控制逻辑校验不可用，请稍后重试` | 不适用：`analyzeAssetGraph()` 对控制逻辑是**就地**校验并把问题放进 `missing`，不抛。所以这里没有那句兜底，也不会误拦 |
 * | 分析整体抛错且认不出是哪条脚本 | 退化成 `fallbackCycles()`（只查环，放行悬空引用） | 同样退化成循环检测，并**原样保留** Kotlin 的 `fallbackCycles()` 语义（见 {@link fallbackCycles}） |
 *
 * ## `scope` 的语义（照抄，别改）
 *
 * `scope` 是**本次写入的标识集合**：只拦本次引入的违规。租户里既有的无关脏数据
 * （比如一张旧画面指向了已删除的位号）不该阻断「改一个变量的名称」。
 * 传 `null` 表示「全量判定」—— 那条路径只有工程包导入会用到。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { analyzeAssetGraph, type ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import type { ScadaAssetView } from '../shared/index.ts'

/** 判定结果里最多带几条：Kotlin `violations.take(3).joinToString("；")`。 */
const MAXIMUM_REPORTED = 3

/** 解释器给出的引用分析（`AssetGraphAnalysis`，与 `assets.mjs` 同形）。 */
interface GraphAnalysis {
  readonly cycles: readonly (readonly string[])[]
  readonly missing: readonly { readonly code: string; readonly name: string; readonly message: string }[]
}

/**
 * 候选资产集合的引用完整性（Kotlin `ScadaReferenceGuard.violations()`）。
 *
 * 返回**可读的违规说明**；空数组表示通过。分两步是为了让调用方能只取说明
 * 拼进自己的文案（`requireIntact()` 是「拒绝」那一半）。
 *
 * 短路条件：本次写入的都是图元时直接放行。图元自身只有身份，既不会悬空引用别人
 * （内容是自包含的部件与端口），也不会成环；而一份巨型复合图元目录整份送进
 * 解释器是几百毫秒的白工。Kotlin 注释里那句话在这里逐字成立。
 */
export function violations(
  assets: readonly ScadaAssetView[],
  scope: ReadonlySet<string> | null = null,
): readonly string[] {
  const scoped = scope === null ? assets : assets.filter((asset) => scope.has(asset.code))
  if (scoped.length > 0 && scoped.every((asset) => asset.kind === 'SYMBOL')) {
    return []
  }
  const inScope = (code: string): boolean => scope === null || scope.has(code)
  let analysis: GraphAnalysis
  try {
    analysis = analyzeGraph(assets)
  } catch (error) {
    // 唯一已知的抛出点是脚本语法错误（`assets.mjs` 的 SCRIPT 分支）。识别得出来就
    // 原样报给用户 —— 那句消息里已经带了「哪个脚本、第几行第几列」。
    const message = error instanceof Error ? error.message : ''
    if (message.length > 0 && mentionsScopedScript(message, assets, scope)) {
      return [message]
    }
    // 认不出来就当分析不可用：退化成确定性环路检测（与 Kotlin 同一个兜底）。
    // 放行悬空引用是**已知代价**，而拦住全部保存会让一次解释器缺陷变成「谁都存不了」。
    return cycleViolations(fallbackCycles(assets), inScope)
  }
  return [
    ...analysis.missing
      .filter((issue) => inScope(issue.code))
      .map((issue) => `${issue.name}（${issue.code}）${issue.message}`),
    // 环一定经过本次写入的资产，否则不会是新引入的循环。
    ...cycleViolations(analysis.cycles, inScope),
  ]
}

/**
 * 任一违规都整批拒绝（Kotlin `requireIntact()`）。
 *
 * 文案是 `画面引用校验未通过：<前三条，分号分隔>` —— 即使这次写的是变量表也一样，
 * 因为这句是**引用**层面的错误（画面、大屏、脚本都可能是引用方），不是点表格式问题。
 * 前端把这两类分成不同的提示：点表问题指向行号，引用问题指向对象图。
 */
export function requireIntact(
  assets: readonly ScadaAssetView[],
  scope: ReadonlySet<string> | null = null,
): void {
  const found = violations(assets, scope)
  if (found.length > 0) {
    throw platformError('validation', `画面引用校验未通过：${found.slice(0, MAXIMUM_REPORTED).join('；')}`)
  }
}

/** 环 → 可读说明（`存在循环依赖：a → b → a`）。 */
function cycleViolations(
  cycles: readonly (readonly string[])[],
  inScope: (code: string) => boolean,
): readonly string[] {
  return cycles
    .filter((ring) => ring.some((code) => inScope(code)))
    .map((ring) => `存在循环依赖：${ring.join(' → ')}`)
}

/**
 * 把资产喂给共享解释器。
 *
 * 两次类型上的妥协都是**契约形状**，不是偷懒：
 *
 * 1. `kind` 在协议里是 `string`（Kotlin `ScadaAsset.kind: String`，库里那一列也没有
 *    CHECK），而解释器的声明是九种 `kind` 的字面量联合。运行期解释器只做字符串
 *    比较，未知 `kind` 不产生任何边 —— 所以放宽是**忠实**的，收紧反而会漏掉
 *    「库里存了一个未来版本的 kind」这种真实情形。
 * 2. `analysisShape()` 把图元内容投影成空：解释器解析画面引用时只需要
 *    `SYMBOL.code → id`，而单个复合图元可达数 MB。
 */
function analyzeGraph(assets: readonly ScadaAssetView[]): GraphAnalysis {
  const shaped = assets.map((asset) => (asset.kind === 'SYMBOL' ? { ...asset, content: {} } : asset))
  return analyzeAssetGraph(shaped as unknown as ScadaResource[])
}

/**
 * 分享器抛错时判断「是不是本次写入的脚本语法有误」。
 *
 * Kotlin 的版本还要确认消息里带「第 N 行第 M 列」（那是它区分「桥接挂了」与
 * 「脚本写错了」的唯一手段）。这里不需要：`analyzeAssetGraph()` 只对脚本语法抛错，
 * 所以只要消息里点得出一个在 scope 里的脚本标识，就是它。
 */
function mentionsScopedScript(
  message: string,
  assets: readonly ScadaAssetView[],
  scope: ReadonlySet<string> | null,
): boolean {
  return assets.some(
    (asset) => asset.kind === 'SCRIPT'
      && (scope === null || scope.has(asset.code))
      && message.includes(`（${asset.code}）`),
  )
}

/**
 * 解释器不可用时的确定性环路检测（Kotlin `fallbackCycles()`，逐行照抄）。
 *
 * 只取「与现有标识同名」的引用边，只报环、**不报悬空引用** —— 后者需要完整的
 * 语法分析，靠正则冒充会把 `Math`、`abs` 这种内建名判成缺失位号。这条边界是
 * Kotlin 注释里明写的，不是这里的省略。
 *
 * `locals` 里放函数形参与变量自身：一个叫 `value` 的形参不该把同名的位号连成环。
 */
export function fallbackCycles(assets: readonly ScadaAssetView[]): readonly (readonly string[])[] {
  const codes = new Set(
    assets.filter((asset) => asset.kind === 'VARIABLE' || asset.kind === 'FUNCTION').map((asset) => asset.code),
  )
  const edges = new Map<string, readonly string[]>()
  for (const asset of assets) {
    if (asset.kind !== 'VARIABLE' && asset.kind !== 'FUNCTION') {
      continue
    }
    const source = textOf(asset.content.expression) ?? textOf(asset.content.body)
    if (source === null) {
      continue
    }
    const params = Array.isArray(asset.content.params)
      ? asset.content.params.filter((param): param is string => typeof param === 'string')
      : []
    const locals = new Set<string>([...params, asset.code])
    edges.set(
      asset.code,
      referencedIdentifiers(source).filter((code) => codes.has(code) && !locals.has(code))
        .filter((code, index, all) => all.indexOf(code) === index),
    )
  }
  const cycles: (readonly string[])[] = []
  const state = new Map<string, number>()
  const stack: string[] = []
  const walk = (code: string): void => {
    state.set(code, 1)
    stack.push(code)
    for (const next of edges.get(code) ?? []) {
      if (state.get(next) === 1) {
        cycles.push(stack.slice(stack.indexOf(next)))
      } else if (!state.has(next)) {
        walk(next)
      }
    }
    stack.pop()
    state.set(code, 2)
  }
  for (const code of edges.keys()) {
    if (!state.has(code)) {
      walk(code)
    }
  }
  return cycles
}

/**
 * 去掉字符串字面量与行注释后取出标识符（Kotlin `referencedIdentifiers()`）。
 *
 * 双引号里允许反斜杠转义（`"a\"b"`），单引号按「到行尾」处理 —— Kotlin 的正则
 * 就是 `"(?:[^"\\]|\\.)*"` 与 `'[^\r\n]*'` 这两支，这里逐字对应。
 */
function referencedIdentifiers(source: string): readonly string[] {
  const stripped = source.replace(/"(?:[^"\\]|\\.)*"|'[^\r\n]*/g, ' ')
  return stripped.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []
}

/** `as? String`。 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}
