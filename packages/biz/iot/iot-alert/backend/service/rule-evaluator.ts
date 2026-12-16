/**
 * 规则求值器：`RuleEvaluator` 的 TS 对应（S3 补全）。
 *
 * JVM 基线（javap 抽取）：
 * - 12 个比较算子：IS_NULL/IS_NOT_NULL/EQ/NE/GT/GE/LT/LE/IN/NOT_IN/CONTAINS/NOT_CONTAINS
 * - 表达式组：AND（空 children → true）/ OR（空 → false）/ NOT（必须恰好一个 child）
 * - `resolveFact` 按 '.' 拆字段路径逐层取值；`right` 为含 '.' 的字符串时按字段引用解析
 * - 聚合：items 为空 → 不触发；CONTINUOUS 窗口检查样本连续（相邻 ≤ 60s）；
 *   MATCHED_COUNT / TOTAL_COUNT / MATCH_RATIO / DELTA_ABS / DELTA_RATIO
 * - 缺基线数据 → 不触发，说明「基线窗口缺少数据，本次不触发」
 */
import type {
  RuleAggregateMetric,
  RuleComparisonOperator,
  RuleExpressionDsl,
  RuleWhenDsl,
} from '../../shared/index.ts'
import type { CompiledRule } from './rule-compiler.ts'
import { jsonTokenText } from '@zjarlin/platform-wire/backend'
import { compareDecimal, decimalTextOf, parseDecimal } from './rule-number.ts'

export interface EvaluationItem {
  readonly id: string
  readonly name: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly samples: readonly Sample[]
}

export interface Sample {
  readonly sampledAt: string
  readonly quality?: string | null
  /**
   * 采样值本身。冻结 Kotlin `continuousEvidence()` 用
   * `(sample.value as? Number) != null` 过滤，非数值样本不参与连续窗口的跨度
   * 判定。TS 侧 19 位整数以 `JSON.rawJSON` 标记出现（`typeof` 是 object），
   * 这里用 `jsonTokenText()` 把它与普通数字一起认作数值。
   */
  readonly value?: unknown
}

export interface EvaluationContext {
  readonly rootObjectId: string
  readonly rootObjectName: string
  /** 设备所属租户；规则版本没带租户时用它给告警定租户。 */
  readonly tenantId?: string | null
  readonly facts: Readonly<Record<string, unknown>>
  readonly items: readonly EvaluationItem[]
  readonly baselineItems: readonly EvaluationItem[]
  readonly baselineAvailable: boolean
  /**
   * 流式聚合的预计算计数。
   *
   * 产品成员超过内存扫描规模时，采集侧逐页累计命中数与连续窗口过滤结果，
   * 不再把全部 item 留在上下文里。存在该字段时 `items` / `baselineItems`
   * 可以是空数组，聚合求值只读这里的计数。
   */
  readonly aggregateSummary?: AggregateEvaluationSummary
}

export interface AggregateEvaluationSummary {
  /** 当前窗口全部 item 数，也是 MATCH_RATIO 的分母。 */
  readonly totalCount: number
  /** 通过谓词且满足连续窗口条件的 item 数。 */
  readonly matchedCount: number
  /** 基线 item 的原始数量，用来区分「未配置基线」与「基线样本全部不合格」。 */
  readonly baselineItemCount: number
  /** 基线中满足连续窗口条件的 item 数。 */
  readonly baselineTotalCount: number
  /** 基线中同时满足连续窗口与谓词的 item 数。 */
  readonly baselineMatchedCount: number
}

export interface AggregateItemContribution {
  /** 是否进入连续窗口证据集合；非连续规则恒为 true。 */
  readonly eligible: boolean
  /** 是否同时满足证据条件与聚合谓词。 */
  readonly matched: boolean
}

export interface EvaluationResult {
  readonly matched: boolean
  readonly reason: string
  readonly actualValue: number | null
  readonly expectedValue: number | null
  readonly facts: Readonly<Record<string, unknown>>
}

/** 顶层数值投影只接受 `number | string`；`bigint` 不允许再转成 `number`。 */
type ProjectableValue = number | string

const MAX_SAMPLE_GAP_MS = 60_000

/** 旧 DSL 的可选字段会以 null 落到 JSON：null 与 undefined 一样视为未配置。 */
function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined
}

export function evaluate(compiled: CompiledRule, context: EvaluationContext): EvaluationResult {
  const dsl = compiled.dsl
  if (present(dsl.scope.filter)) {
    const filter = dsl.scope.filter
    if (!evaluateCondition(filter.left, filter.operator, filter.right, filter.values, context.facts)) {
      return result(false, '未满足根对象过滤条件', context.facts)
    }
  }
  if (present(dsl.scope.filterExpression)) {
    if (!evaluateExpression(dsl.scope.filterExpression, context.facts)) {
      return result(false, '未满足根对象过滤条件', context.facts)
    }
  }
  if (dsl.when.type === 'CONDITION') {
    const matched = evaluateExpression(dsl.when.predicate, context.facts)
    const leaf = singleLeaf(dsl.when.predicate)
    const actual = projectInput(leaf?.left === undefined ? undefined : resolveFact(leaf.left, context.facts))
    const expected = projectInput(leaf?.right === undefined ? undefined : resolveRight(leaf.right, context.facts))
    return result(matched, matched ? '条件满足' : '条件不满足', context.facts, {
      ...(actual === undefined ? {} : { actual }),
      ...(expected === undefined ? {} : { expected }),
    })
  }
  return evaluateAggregate(dsl.when, context)
}

/**
 * 单个 item 对聚合分子的贡献；流式分页与内存求值共用这一份连续窗口判据。
 *
 * 连续窗口只影响分子，`totalCount` 仍由调用方按全部成员累计，保持既有
 * MATCH_RATIO 的分母语义。
 */
export function aggregateItemContribution(
  when: RuleWhenDsl,
  item: EvaluationItem,
): AggregateItemContribution {
  const durationMs = parseDuration(when.window?.duration ?? 'PT0S')
  const eligible = durationMs === 0 || when.window?.type !== 'CONTINUOUS'
    || continuousEvidence(item.samples, durationMs)
  return {
    eligible,
    matched: eligible && evaluateExpression(when.predicate, item.facts),
  }
}

export function evaluateExpression(
  expression: RuleExpressionDsl,
  facts: Readonly<Record<string, unknown>>,
): boolean {
  if (expression.type === 'CONDITION') {
    if (!present(expression.left) || !present(expression.operator)) {
      throw new Error('条件缺少 left 或 operator')
    }
    return evaluateCondition(expression.left, expression.operator, expression.right, expression.values, facts)
  }
  const children = expression.children ?? []
  if (expression.groupOperator === 'AND') {
    return children.every((child) => evaluateExpression(child, facts))
  }
  if (expression.groupOperator === 'OR') {
    return children.some((child) => evaluateExpression(child, facts))
  }
  if (expression.groupOperator === 'NOT') {
    if (children.length !== 1) throw new Error('非运算必须且只能包含一个子条件')
    return !evaluateExpression(children[0] as RuleExpressionDsl, facts)
  }
  throw new Error('条件组缺少组合方式')
}

export function evaluateCondition(
  left: string,
  operator: RuleComparisonOperator | undefined,
  right: unknown,
  values: readonly unknown[] | undefined,
  facts: Readonly<Record<string, unknown>>,
): boolean {
  if (!present(left) || !present(operator)) return false
  const fact = resolveFact(left, facts)
  const resolvedRight = resolveRight(right, facts)
  switch (operator) {
    case 'IS_NULL': return fact === null || fact === undefined
    case 'IS_NOT_NULL': return fact !== null && fact !== undefined
    case 'EQ': return compareEquality(fact, resolvedRight)
    case 'NE': return !compareEquality(fact, resolvedRight)
    case 'IN': return (values ?? []).some((value) => compareEquality(fact, resolveRight(value, facts)))
    case 'NOT_IN': return !(values ?? []).some((value) => compareEquality(fact, resolveRight(value, facts)))
    case 'CONTAINS': return fact !== null && fact !== undefined && String(fact).includes(String(resolvedRight ?? ''))
    case 'NOT_CONTAINS': return fact !== null && fact !== undefined && !String(fact).includes(String(resolvedRight ?? ''))
    default: {
      // 19 位设备编号、长整型事件字段与高精度小数都可能是十进制文本。先转
      // JavaScript `number` 会把相邻值舍成同一个双精度数，规则因此漏报或误报。
      const left = parseDecimal(fact)
      const right = parseDecimal(resolvedRight)
      if (left === null || right === null) return false
      const comparison = compareDecimal(left, right)
      switch (operator) {
        case 'GT': return comparison > 0
        case 'GE': return comparison >= 0
        case 'LT': return comparison < 0
        case 'LE': return comparison <= 0
        default: return false
      }
    }
  }
}

function evaluateAggregate(when: RuleWhenDsl, context: EvaluationContext): EvaluationResult {
  const summary = context.aggregateSummary
  if ((summary?.totalCount ?? context.items.length) === 0) {
    return result(false, '聚合来源为空，不触发', context.facts)
  }
  const durationMs = parseDuration(when.window?.duration ?? 'PT0S')
  const having = when.having
  if (!present(having)) return result(false, '缺少聚合阈值', context.facts)

  let matchedCount: number
  let totalCount: number
  if (summary !== undefined) {
    matchedCount = summary.matchedCount
    totalCount = summary.totalCount
  } else {
    const eligibleItems = durationMs === 0 || when.window?.type !== 'CONTINUOUS'
      ? context.items
      : context.items.filter((item) => continuousEvidence(item.samples, durationMs))
    matchedCount = eligibleItems.filter((item) => evaluateExpression(when.predicate, item.facts)).length
    totalCount = context.items.length
  }
  const ratio = totalCount === 0 ? 0 : matchedCount / totalCount
  let current = aggregateOf(having.metric, matchedCount, totalCount, ratio)
  const facts: Record<string, unknown> = {
    ...context.facts,
    matchedCount,
    totalCount,
    matchRatio: ratio,
    windowHours: Math.round(durationMs / 3_600_000),
  }
  if (having.metric === 'DELTA_ABS' || having.metric === 'DELTA_RATIO') {
    const baselineKind = when.baseline?.kind ?? 'PREVIOUS_PERIOD'
    const baselineItemCount = summary?.baselineItemCount ?? context.baselineItems.length
    if (!context.baselineAvailable || baselineItemCount === 0) {
      // 冻结 Kotlin `baselineMissing()` 同样把基线种类与可用性写进 facts：
      // 执行记录与告警详情靠这两个字段区分“没配基线”和“基线窗口没数据”。
      facts.baselineAvailable = false
      facts.baselineKind = baselineKind
      return result(false, '基线窗口缺少数据，本次不触发', facts)
    }
    // 基线条目也要过连续窗口判定。当前窗口只对 `items` 过滤、基线却按全部条目
    // 计数时，同一个 CONTINUOUS 规则会在两段数据上使用不同的证据口径。
    let baselineCount: number
    let baselineTotal: number
    if (summary !== undefined) {
      baselineCount = summary.baselineMatchedCount
      baselineTotal = summary.baselineTotalCount
    } else {
      const baselineItems = durationMs === 0 || when.window?.type !== 'CONTINUOUS'
        ? context.baselineItems
        : context.baselineItems.filter((item) => continuousEvidence(item.samples, durationMs))
      baselineCount = baselineItems.filter((item) => evaluateExpression(when.predicate, item.facts)).length
      baselineTotal = baselineItems.length
    }
    const baselineRatio = baselineTotal === 0 ? 0 : baselineCount / baselineTotal
    // 差值指标比较的是命中比例，不是条目计数。基线为 0 只有变化率无法表达，
    // 绝对差值仍有意义（current - 0）；旧实现把两者一起拒绝会让
    // “从无到有”的差值规则永远不触发。
    if (having.metric === 'DELTA_RATIO' && baselineRatio === 0) {
      facts.baselineRatio = baselineRatio
      facts.baselineAvailable = true
      facts.baselineKind = baselineKind
      return result(false, '基线值为 0，无法计算变化率，本次不触发', facts)
    }
    current = having.metric === 'DELTA_ABS'
      ? current - baselineRatio
      // 冻结 Kotlin 的 `DELTA_RATIO` 是比例差，不是百分数：当前 100%、基线
      // 50% 得 1.0。旧实现再乘 100 会把阈值放大一百倍。
      : (current - baselineRatio) / baselineRatio
    facts.baselineRatio = baselineRatio
    facts.baselineAvailable = true
    facts.baselineKind = baselineKind
  }
  // 聚合指标是计数或比值，最终仍以十进制文本参与比较：这样阈值 `0.1` 与
  // 计算出的 `0.10000000000000002` 不会被双精度误差误判成相等。
  const expected = parseDecimal(having.value)
  const actual = parseDecimal(current)
  const matched = expected === null || actual === null
    ? false
    : compareByOperator(compareDecimal(actual, expected), having.operator)
  const expectedText = jsonTokenText(having.value)
    ?? (typeof having.value === 'string' ? having.value : String(having.value))
  return result(
    matched,
    matched ? '聚合条件满足' : '聚合条件不满足',
    facts,
    { actual: current, expected: expectedText },
  )
}

function aggregateOf(metric: RuleAggregateMetric, matched: number, total: number, ratio: number): number {
  if (metric === 'MATCHED_COUNT') return matched
  if (metric === 'TOTAL_COUNT') return total
  if (metric === 'MATCH_RATIO') return ratio
  return ratio
}

/** 聚合阈值比较只接收已经精确解析出的十进制结果。 */
function compareByOperator(comparison: number, operator: RuleComparisonOperator): boolean {
  switch (operator) {
    case 'EQ': return comparison === 0
    case 'NE': return comparison !== 0
    case 'GT': return comparison > 0
    case 'GE': return comparison >= 0
    case 'LT': return comparison < 0
    case 'LE': return comparison <= 0
    default: return false
  }
}

/**
 * 连续窗口判定，逐条对齐冻结 Kotlin `RuleEvaluator.continuousEvidence()`：
 *
 * 1. 只保留质量 `OK` 且值是数值的样本。Kotlin 的 `quality == "OK"` 是精确比较，
 *    所以缺省质量码不计入；旧 TS 把 `undefined` / `null` 也当成 OK，会让没有
 *    质量码的行凭空延长连续区间。
 * 2. 窗口锚定在**最后一条**样本：跨度必须覆盖 `[末条 - 窗口, 末条]`。旧实现按
 *    首条样本计算跨度，短窗口可能被一段较早的孤立样本满足。
 * 3. 相邻样本间隔超过 60 秒即判否。旧实现把超过 60 秒的间隔当成「重新锚定」
 *    继续向后找，等于承认一段没有数据的空档也是连续证据。
 */
function continuousEvidence(samples: readonly Sample[], durationMs: number): boolean {
  if (durationMs === 0) return true
  if (samples.length === 0) return false
  const ordered = samples
    .filter((sample) => sample.quality === 'OK' && isNumericSample(sample.value))
    .map((sample) => ({ time: Date.parse(sample.sampledAt) }))
    .filter((sample) => Number.isFinite(sample.time))
    .sort((a, b) => a.time - b.time)
  if (ordered.length === 0) return false
  const end = ordered[ordered.length - 1] as { readonly time: number }
  const start = end.time - durationMs
  const first = ordered[0] as { readonly time: number }
  if (first.time > start) return false
  let previous = first.time
  for (let i = 1; i < ordered.length; i += 1) {
    const current = ordered[i] as { readonly time: number }
    if (current.time - previous > MAX_SAMPLE_GAP_MS) return false
    previous = current.time
  }
  // 末条样本到窗口末端的时间差由排序保证为 0；保留这条判断是为了与 Kotlin
  // 的 `Duration.between(previous, end) <= MAX_SAMPLE_GAP` 结构一致。
  return end.time - previous <= MAX_SAMPLE_GAP_MS
}

/**
 * 样本值是否为数值。
 *
 * 与冻结 Kotlin 的 `(sample.value as? Number) != null` 同口径：普通数字与
 * `JSON.rawJSON` 保真数都算，布尔、字符串、null 与普通对象都不算。字符串
 * `"90"` 在 JVM 上不是 Number，若在这里放宽会让同一批样本在两处得出不同结论。
 */
function isNumericSample(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'bigint') return true
  const token = jsonTokenText(value)
  return token !== undefined && parseDecimal(token) !== null
}

function parseDuration(text: string): number {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text)
  if (match === null) return 0
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((v) => v === undefined ? 0 : Number(v))
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
}

function singleLeaf(expression: RuleExpressionDsl): RuleExpressionDsl | null {
  if (expression.type === 'CONDITION') return expression
  const children = expression.children ?? []
  return children.length === 1 ? singleLeaf(children[0] as RuleExpressionDsl) : null
}

function resolveFact(path: string, facts: Readonly<Record<string, unknown>>): unknown {
  // 两种 facts 形状都支持：扁平键（'device.telemetry.temperature'）与对应的嵌套对象。
  // 遥测样本与规则执行记录用扁平键；物模型上下文用嵌套对象。
  if (Object.prototype.hasOwnProperty.call(facts, path)) return facts[path]
  let current: unknown = facts
  for (const segment of path.split('.')) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function resolveRight(value: unknown, facts: Readonly<Record<string, unknown>>): unknown {
  // `right` 含点时按字段路径解析，但十进制字面量本身也含点（`0.30`、`1.5`）。
  // 若把它当路径，去 facts 里查 `0.30` 只会得到 undefined，阈值条件恒假。
  // 纯十进制文本必须优先当字面量；真正的字段路径（`device.threshold`）不以
  // 数字开头，两者不会冲突。
  if (typeof value === 'string' && value.includes('.') && parseDecimal(value) === null) {
    return resolveFact(value, facts)
  }
  return value
}

function compareEquality(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  const left = parseDecimal(a)
  const right = parseDecimal(b)
  if (left !== null && right !== null) return compareDecimal(left, right) === 0
  return String(a ?? '') === String(b ?? '')
}

/** 给旧的数值投影接口保留有限数；精确文本走 `facts.actualValue` / `expectedValue`。 */
function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function result(
  matched: boolean,
  reason: string,
  facts: Readonly<Record<string, unknown>>,
  extra: { readonly actual?: ProjectableValue; readonly expected?: ProjectableValue } = {},
): EvaluationResult {
  // 告警写入与执行记录读取的是 `facts`，不是顶层投影。把精确十进制文本放进
  // facts，`iot_fault_alarm.metric_value` / `threshold_value` 才能保留 19 位
  // 原文；顶层字段仍保留旧数值形态，避免改坏只读模拟的既有消费者。
  const actualText = valueTextOf(extra.actual)
  const expectedText = valueTextOf(extra.expected)
  const exactFacts = {
    ...facts,
    ...(actualText === undefined ? {} : { actualValue: actualText }),
    ...(expectedText === undefined ? {} : { expectedValue: expectedText }),
  }
  return {
    matched,
    reason,
    facts: exactFacts,
    actualValue: extra.actual === undefined ? null : toNumber(extra.actual),
    expectedValue: extra.expected === undefined ? null : toNumber(extra.expected),
  }
}

/** 数值一律用精确十进制文本；非数值标量保留原字符串，空值不下发。 */
function valueTextOf(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  const decimal = decimalTextOf(value)
  if (decimal !== null) return decimal
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') return String(value)
  return undefined
}

/** 顶层接口只保留历史数值投影；`bigint` 与对象值不再进入这里。 */
function projectInput(value: unknown): ProjectableValue | undefined {
  if (typeof value === 'number' || typeof value === 'string') return value
  return undefined
}
