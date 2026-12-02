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

export interface EvaluationItem {
  readonly id: string
  readonly name: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly samples: readonly Sample[]
}

export interface Sample {
  readonly sampledAt: string
  readonly quality?: string | null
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
}

export interface EvaluationResult {
  readonly matched: boolean
  readonly reason: string
  readonly actualValue: number | null
  readonly expectedValue: number | null
  readonly facts: Readonly<Record<string, unknown>>
}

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
    return result(matched, matched ? '条件满足' : '条件不满足', context.facts, {
      ...(leaf?.left === undefined ? {} : { actual: resolveFact(leaf.left, context.facts) }),
      ...(leaf?.right === undefined ? {} : { expected: leaf.right }),
    })
  }
  return evaluateAggregate(dsl.when, context)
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
      const a = toNumber(fact)
      const b = toNumber(resolvedRight)
      if (a === null || b === null) return false
      switch (operator) {
        case 'GT': return a > b
        case 'GE': return a >= b
        case 'LT': return a < b
        case 'LE': return a <= b
        default: return false
      }
    }
  }
}

function evaluateAggregate(when: RuleWhenDsl, context: EvaluationContext): EvaluationResult {
  if (context.items.length === 0) {
    return result(false, '聚合来源为空，不触发', context.facts)
  }
  const durationMs = parseDuration(when.window?.duration ?? 'PT0S')
  const items = durationMs === 0 || when.window?.type !== 'CONTINUOUS'
    ? context.items
    : context.items.filter((item) => continuousEvidence(item.samples, durationMs))
  const having = when.having
  if (!present(having)) return result(false, '缺少聚合阈值', context.facts)

  const matchedCount = items.filter((item) => evaluateExpression(when.predicate, item.facts)).length
  const totalCount = context.items.length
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
    if (!context.baselineAvailable || context.baselineItems.length === 0) {
      return result(false, '基线窗口缺少数据，本次不触发', facts)
    }
    const baselineCount = context.baselineItems.filter((item) => evaluateExpression(when.predicate, item.facts)).length
    const baselineTotal = context.baselineItems.length
    const baselineRatio = baselineTotal === 0 ? 0 : baselineCount / baselineTotal
    const baseline = aggregateOf('MATCH_RATIO', baselineCount, baselineTotal, baselineRatio)
    if (baseline === 0) return result(false, '基线值为 0，无法计算变化率，本次不触发', facts)
    current = having.metric === 'DELTA_ABS' ? current - baseline : ((current - baseline) / baseline) * 100
    facts.baselineRatio = baselineRatio
    facts.baselineAvailable = true
    facts.baselineKind = when.baseline?.kind ?? 'PREVIOUS_PERIOD'
  }
  const expected = Number(having.value)
  const matched = compareByOperator(current, expected, having.operator)
  return result(matched, matched ? '聚合条件满足' : '聚合条件不满足', facts, { actual: current, expected })
}

function aggregateOf(metric: RuleAggregateMetric, matched: number, total: number, ratio: number): number {
  if (metric === 'MATCHED_COUNT') return matched
  if (metric === 'TOTAL_COUNT') return total
  if (metric === 'MATCH_RATIO') return ratio
  return ratio
}

function compareByOperator(a: number, b: number, operator: RuleComparisonOperator): boolean {
  switch (operator) {
    case 'EQ': return a === b
    case 'NE': return a !== b
    case 'GT': return a > b
    case 'GE': return a >= b
    case 'LT': return a < b
    case 'LE': return a <= b
    default: return false
  }
}

function continuousEvidence(samples: readonly Sample[], durationMs: number): boolean {
  if (durationMs === 0) return true
  const ok = samples
    .filter((sample) => sample.quality === undefined || sample.quality === null || sample.quality === 'OK')
    .map((sample) => ({ ...sample, time: Date.parse(sample.sampledAt) }))
    .filter((sample) => Number.isFinite(sample.time))
    .sort((a, b) => a.time - b.time)
  if (ok.length === 0) return false
  const first = ok[0] as { readonly time: number }
  const last = ok[ok.length - 1] as { readonly time: number }
  if (last.time < first.time + durationMs) return false
  let anchor = 0
  for (let i = 1; i < ok.length; i += 1) {
    const previous = ok[i - 1] as { readonly time: number }
    const current = ok[i] as { readonly time: number }
    if (current.time - previous.time > MAX_SAMPLE_GAP_MS) anchor = i
  }
  const tail = ok[ok.length - 1] as { readonly time: number }
  const head = ok[anchor] as { readonly time: number }
  return tail.time >= head.time + durationMs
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
  if (typeof value === 'string' && value.includes('.')) return resolveFact(value, facts)
  return value
}

function compareEquality(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (isNumberLike(a) && isNumberLike(b)) return toNumber(a) === toNumber(b)
  return String(a ?? '') === String(b ?? '')
}

function isNumberLike(value: unknown): boolean {
  return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
}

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
  extra: { readonly actual?: unknown; readonly expected?: unknown } = {},
): EvaluationResult {
  return {
    matched,
    reason,
    facts,
    actualValue: extra.actual === undefined ? null : toNumber(extra.actual),
    expectedValue: extra.expected === undefined ? null : toNumber(extra.expected),
  }
}
