/**
 * 计算点位的求值编排（纯函数，不碰数据库）。
 *
 * 输入是「定义 + 输入当前值 + 上次状态 + 现在」，输出是「该写的最新/历史样本 +
 * 该回写的状态 + 给人看的说明」。所有落库动作留给调用方（采集 worker 或 `/test`），
 * 于是三条容易出错的语义可以脱离数据库被穷举测到：
 *
 * 1. **质量取最差**：一个输入 BAD，输出不能是 OK；
 * 2. **积分按真实 Δt clamp**：进程被挂起 10 分钟，不能把 10 分钟当成一个采样周期
 *    乘进去（那会凭空多出一大段流量），也不能把它当 0（那会静默丢一段）；
 * 3. **窗口只在边界产点**：每 5 秒产一个「本小时用电」会让曲线和告警都没法用。
 *
 * 恢复语义：积分累计值存在 `iot_computed_state.accumulator` 里，重启后接着累加，
 * 不从头开始；采集器停摆带来的空档按「不积分 + BAD」标注，不猜、不插值。
 */
import {
  COMPUTED_DEFAULT_INTERVAL_MILLIS,
  COMPUTED_DEFAULT_RATE_WINDOW_SECONDS,
  COMPUTED_DEFAULT_WINDOW_SECONDS,
  COMPUTED_MIN_STALE_MILLIS,
  COMPUTED_QUALITY_RANK,
  collectExpressionKeys,
  type ComputedExpression,
  type ComputedInputValue,
  type ComputedPointDefinition,
  type ComputedPointState,
} from '../../shared/computed-point.ts'
import type { PropertySample } from '../../shared/assembly.ts'
import { evaluateComputedExpression, roundToPrecision } from './computed-expression.ts'

/** 一次求值的输入。 */
export interface ComputedEvaluationInput {
  /** 只应传启用中的定义；停止采集的设备不该走到这里。 */
  readonly definitions: readonly ComputedPointDefinition[]
  /** 按点位键索引的当前值（普通测点来自 `iot_aggregate_latest`）。 */
  readonly latest: ReadonlyMap<string, ComputedInputValue>
  /** 按计算点 id 索引的上次状态。 */
  readonly states: ReadonlyMap<string, ComputedPointState>
  readonly nowMillis: number
  /** 采集周期，用于推算「多久没来新值就算过期」与积分间隔上限。 */
  readonly intervalMillis?: number
  /**
   * 这台设备的**源测点采集周期**（各连接 `intervalMillis` 的最大值）。
   *
   * 过期判据不能只看求值周期：`intervalMillis` 是计算点自己的 5 秒节拍，而源测点
   * 可能 60 秒才采一次。只按 5 秒 × 3 = 30 秒判，会让一台正常上报的设备**每个采集
   * 周期的后半段都判过期**，日志刷满「已过期（超过 30 秒没有新值）」，
   * 计算点则一直是 `STALE` + 空值。所以默认判据取「求值周期 × 3、30 秒、采集周期 × 2」
   * 三者里的最大值；某个点显式配了 `staleMillis` 就只用它的配置值。
   */
  readonly sourceIntervalMillis?: number | null
}

/** 一次求值的产出。 */export interface ComputedEvaluation {
  /** 应当写入 latest + history 的样本。 */
  readonly samples: readonly PropertySample[]
  /** 应当回写状态的计算点（只含发生变化的）。 */
  readonly states: readonly ComputedPointState[]
  /** 每个计算点的历史压缩精度（键 → 精度），交给写侧压缩用。 */
  readonly precisions: ReadonlyMap<string, number | null>
  /** 给人看的说明（跳过原因、错误），采集侧按批打一行日志。 */
  readonly notes: readonly string[]
}

/** 状态是否发生变化：五个字段逐一比。 */
function sameState(left: ComputedPointState | undefined, right: ComputedPointState): boolean {
  if (left === undefined) return false
  return left.accumulator === right.accumulator
    && left.lastSourceMillis === right.lastSourceMillis
    && left.windowStartMillis === right.windowStartMillis
    && left.windowEmittedMillis === right.windowEmittedMillis
    && baselineText(left.windowBaseline) === baselineText(right.windowBaseline)
}

function baselineText(baseline: Readonly<Record<string, number>> | null): string {
  if (baseline === null) return ''
  return Object.keys(baseline).sort().map((key) => `${key}=${baseline[key]}`).join(',')
}

/** 按依赖关系排出求值顺序：被引用的计算点先算。 */
function topological(definitions: readonly ComputedPointDefinition[]): {
  readonly ordered: readonly ComputedPointDefinition[]
  readonly cyclic: readonly string[]
} {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition] as const))
  const ordered: ComputedPointDefinition[] = []
  const cyclic: string[] = []
  const state = new Map<string, 'VISITING' | 'DONE'>()

  const visit = (definition: ComputedPointDefinition): void => {
    const mark = state.get(definition.key)
    if (mark === 'DONE') return
    if (mark === 'VISITING') {
      cyclic.push(definition.key)
      return
    }
    state.set(definition.key, 'VISITING')
    for (const key of definition.inputs) {
      const dependency = byKey.get(key)
      if (dependency !== undefined) visit(dependency)
    }
    state.set(definition.key, 'DONE')
    ordered.push(definition)
  }

  for (const definition of definitions) visit(definition)
  return { ordered, cyclic }
}

/**
 * 一批定义求值一次。
 *
 * 调用方负责「只在主任期求值」：多实例同时写同一行 latest，后写覆盖前写看着无害，
 * 但积分累加与窗口边界会各算一遍，累计值会翻倍。主任期判据在 worker 的 `LeaderLoop`。
 */
export function evaluateComputedPoints(input: ComputedEvaluationInput): ComputedEvaluation {
  const intervalMillis = Math.max(1_000, input.intervalMillis ?? COMPUTED_DEFAULT_INTERVAL_MILLIS)
  /** 见 `ComputedEvaluationInput.sourceIntervalMillis`：源测点的采集周期，缺省按 0 处理。 */
  const defaultStaleMillis = Math.max(
    intervalMillis * 3,
    COMPUTED_MIN_STALE_MILLIS,
    Math.max(0, input.sourceIntervalMillis ?? 0) * 2,
  )
  const samples: PropertySample[] = []
  const stateWrites: ComputedPointState[] = []
  const precisions = new Map<string, number | null>()
  const notes: string[] = []
  /** 本次已经算出的计算点值，供依赖它的另一些计算点直接使用。 */
  const local = new Map<string, ComputedInputValue>()
  const { ordered, cyclic } = topological(input.definitions)
  for (const key of cyclic) notes.push(`计算点 ${key} 存在循环引用，本轮跳过`)

  for (const definition of ordered) {
    precisions.set(definition.key, definition.historyPrecision)
    const previous = input.states.get(definition.id)
    const resolved = resolveInputs(definition, input.latest, local, input.nowMillis, defaultStaleMillis)
    const outcome = evaluateOne(definition, resolved, previous, input.nowMillis, intervalMillis)
    if (outcome.sample !== undefined) samples.push(outcome.sample)
    // 任何产出（含 `null` 值）都登记到 local：下游计算点要跟着一起降级，
    // 而不是回头去读一个可能是上一轮的 latest 行。
    // `PropertySample.value` 是 `unknown`（协议原始样本可以是对象/布尔），这里只
    // 认数值：不是数就按「没有值」传给下游，绝不做 Number() 强转。
    const produced = outcome.sample?.value
    local.set(definition.key, {
      value: typeof produced === 'number' && Number.isFinite(produced) ? produced : null,
      quality: outcome.sample?.quality ?? 'WAITING',
      sourceTimeMillis: outcome.sample?.sourceTimeMillis ?? null,
    })
    if (outcome.state !== undefined && !sameState(previous, outcome.state)) stateWrites.push(outcome.state)
    if (outcome.note !== null) notes.push(`${definition.key}：${outcome.note}`)
  }

  return { samples, states: stateWrites, precisions, notes }
}

interface ResolvedInput {
  readonly values: Map<string, number | null>
  /** 所有输入里最差的质量档位（0 OK / 1 WAITING / 2 STALE / 3 BAD）。 */
  readonly rank: number
  /** 第一个让质量降级的原因，直接进样本 `error`。 */
  readonly reason: string | null
  /** 输入里最新的采到时刻（样本的 `sourceTime`）。 */
  readonly newestSourceMillis: number | null
}

function resolveInputs(
  definition: ComputedPointDefinition,
  latest: ReadonlyMap<string, ComputedInputValue>,
  local: ReadonlyMap<string, ComputedInputValue>,
  nowMillis: number,
  defaultStaleMillis: number,
): ResolvedInput {
  const staleMillis = definition.staleMillis ?? defaultStaleMillis
  const values = new Map<string, number | null>()
  let rank = 0
  let reason: string | null = null
  let newestSourceMillis: number | null = null
  for (const key of definition.inputs.length > 0 ? definition.inputs : collectExpressionKeys(definition.expression)) {
    const value = local.get(key) ?? latest.get(key)
    if (value === undefined || value.value === null) {
      values.set(key, null)
      if (rank < 1) {
        rank = 1
        reason = `点位 ${key} 没有可用值`
      }
      continue
    }
    values.set(key, value.value)
    const qualityRank = COMPUTED_QUALITY_RANK[value.quality] ?? 3
    /**
     * 「多久没有新值」看两条时钟：设备给了源时间就用源时间，没给（Modbus/TCP 这类
     * 协议恒空）就用采样入库时刻。只看源时间时，所有无时间戳协议都会被判过期——
     * 源测点每秒刷「正常」，计算点却一直 `STALE` + 空值。
     */
    const freshnessMillis = value.sourceTimeMillis ?? value.sampledAtMillis ?? null
    const stale = freshnessMillis === null || nowMillis - freshnessMillis > staleMillis
    const effective = stale ? Math.max(qualityRank, 2) : qualityRank
    if (effective > rank) {
      rank = effective
      reason = stale && qualityRank === 0
        ? `点位 ${key} 已过期（超过 ${Math.round(staleMillis / 1000)} 秒没有新值）`
        : `点位 ${key} 的质量为 ${value.quality}`
    }
    if (freshnessMillis !== null
      && (newestSourceMillis === null || freshnessMillis > newestSourceMillis)) {
      newestSourceMillis = freshnessMillis
    }
  }
  return { values, rank, reason, newestSourceMillis }
}

const QUALITY_OF_RANK: readonly string[] = ['OK', 'WAITING', 'STALE', 'BAD']

interface Outcome {
  readonly sample: PropertySample | undefined
  readonly state: ComputedPointState | undefined
  readonly note: string | null
}

function evaluateOne(
  definition: ComputedPointDefinition,
  resolved: ResolvedInput,
  previous: ComputedPointState | undefined,
  nowMillis: number,
  intervalMillis: number,
): Outcome {
  switch (definition.kind) {
    case 'INSTANT':
      return instant(definition, resolved, nowMillis)
    case 'INTEGRAL':
      return integral(definition, resolved, previous, nowMillis, intervalMillis)
    case 'WINDOW':
      return window(definition, resolved, previous, nowMillis)
  }
}

function instant(
  definition: ComputedPointDefinition,
  resolved: ResolvedInput,
  nowMillis: number,
): Outcome {
  const quality = QUALITY_OF_RANK[resolved.rank] ?? 'BAD'
  if (resolved.rank > 0) {
    return {
      sample: sampleOf(definition, null, quality, nowMillis, resolved.reason),
      state: undefined,
      note: resolved.reason,
    }
  }
  const result = evaluateComputedExpression(definition.expression, resolved.values)
  if (result.value === null) {
    return {
      sample: sampleOf(definition, null, 'BAD', nowMillis, result.error),
      state: undefined,
      note: result.error,
    }
  }
  return {
    sample: sampleOf(
      definition,
      roundToPrecision(result.value, definition.precision),
      'OK',
      resolved.newestSourceMillis ?? nowMillis,
      null,
    ),
    state: undefined,
    note: null,
  }
}

/**
 * 积分：`累计 += 速率 / 速率窗口秒数 × Δt 秒`。
 *
 * Δt 取自「上次成功积分到上一次积分」的实际间隔，而不是配置的采集周期——采集抖动、
 * 任务重启都会让两者不同，用配置值会系统性偏差。间隔超过 `staleMillis`（下限 5 个
 * 采集周期）视为采集停摆：这一段的速率不可信，不积分并标 BAD，同时把基准推到当前，
 * 避免恢复后把整段空档按一个速率补进去。
 */
function integral(
  definition: ComputedPointDefinition,
  resolved: ResolvedInput,
  previous: ComputedPointState | undefined,
  nowMillis: number,
  intervalMillis: number,
): Outcome {
  const rateWindowSeconds = definition.rateWindowSeconds ?? COMPUTED_DEFAULT_RATE_WINDOW_SECONDS
  const accumulator = previous?.accumulator ?? 0
  const lastSourceMillis = previous?.lastSourceMillis ?? null
  const maxGapMillis = Math.max(definition.staleMillis ?? 0, intervalMillis * 5, 30_000)

  // 第一次见到这个点：只记基准，同时把「已知累计值」作为首个样本发出去。
  // 不这么做的话，累计类点位在设备刚上线时会有 5 秒空窗，页面显示「—」。
  if (lastSourceMillis === null) {
    return {
      sample: sampleOf(
        definition,
        roundToPrecision(accumulator, definition.precision),
        resolved.rank > 0 ? (QUALITY_OF_RANK[resolved.rank] ?? 'BAD') : 'OK',
        nowMillis,
        resolved.reason,
      ),
      state: withAccumulator(definition, accumulator, nowMillis, previous),
      note: null,
    }
  }

  const deltaMillis = Math.max(0, nowMillis - lastSourceMillis)
  const quality = QUALITY_OF_RANK[resolved.rank] ?? 'BAD'
  if (resolved.rank > 0) {
    return {
      sample: sampleOf(
        definition,
        roundToPrecision(accumulator, definition.precision),
        quality,
        nowMillis,
        resolved.reason,
      ),
      state: withAccumulator(definition, accumulator, nowMillis, previous),
      note: resolved.reason,
    }
  }
  const rate = evaluateComputedExpression(definition.expression, resolved.values)
  if (rate.value === null) {
    return {
      sample: sampleOf(definition, roundToPrecision(accumulator, definition.precision), 'BAD', nowMillis, rate.error),
      state: withAccumulator(definition, accumulator, nowMillis, previous),
      note: rate.error,
    }
  }
  if (deltaMillis > maxGapMillis) {
    return {
      sample: sampleOf(
        definition,
        roundToPrecision(accumulator, definition.precision),
        'BAD',
        nowMillis,
        `采集间隔 ${Math.round(deltaMillis / 1000)} 秒超过上限，本段未累计`,
      ),
      state: withAccumulator(definition, accumulator, nowMillis, previous),
      note: `采集间隔过长（${Math.round(deltaMillis / 1000)} 秒），本段未累计`,
    }
  }
  const next = accumulator + (rate.value / rateWindowSeconds) * (deltaMillis / 1000)
  return {
    sample: sampleOf(definition, roundToPrecision(next, definition.precision), 'OK', nowMillis, null),
    // 状态里存**未收口**的累计值：每轮截断一次，一天下来会偏出可观的一块。
    state: withAccumulator(definition, next, nowMillis, previous),
    note: null,
  }
}

function withAccumulator(
  definition: ComputedPointDefinition,
  accumulator: number,
  lastSourceMillis: number,
  previous: ComputedPointState | undefined,
): ComputedPointState {
  return {
    pointId: definition.id,
    accumulator,
    lastSourceMillis,
    // 累计类不使用窗口字段，但要原样保留（同一个点改类型后状态还能用）。
    windowStartMillis: previous?.windowStartMillis ?? null,
    windowBaseline: previous?.windowBaseline ?? null,
    windowEmittedMillis: previous?.windowEmittedMillis ?? null,
  }
}

/**
 * 窗口：在窗口结束时用「当前值 − 窗口起点值」求值，一个窗口只产一个点。
 *
 * 表达式里的 `POINT` 在窗口语义下表示**本窗口的增量**，例如吨水能耗写成
 * `DIV(POINT:energy, POINT:flow)`。这样同一棵树既能表达瞬时值也能表达窗口差值，
 * 不必再引入第二套文法。
 *
 * 三条刻意行为：
 *
 * - **进程停摆跨过多个窗口时只补最近一个**：补全套要么产生一串不可信的历史点，
 *   要么把存储打满；缺哪个窗口在曲线上看得见，比编造更诚实。
 * - **分母为 0 不产点**：流量计停走时「吨水能耗」没有意义，写 0 会被当成真实效率。
 * - **质量不 OK 也照产**：窗口值来自两端真实采样，标注质量比丢弃更有价值；
 *   只有「增量算不出来」（某一端缺值）才跳过。
 */
function window(
  definition: ComputedPointDefinition,
  resolved: ResolvedInput,
  previous: ComputedPointState | undefined,
  nowMillis: number,
): Outcome {
  const windowMillis = Math.max(60, definition.windowSeconds ?? COMPUTED_DEFAULT_WINDOW_SECONDS) * 1000
  const start = previous?.windowStartMillis ?? null
  const baselineOf = (): Record<string, number> => {
    const baseline: Record<string, number> = {}
    for (const [key, value] of resolved.values) if (value !== null) baseline[key] = value
    return baseline
  }

  if (start === null) {
    return {
      sample: undefined,
      state: {
        pointId: definition.id,
        accumulator: previous?.accumulator ?? null,
        lastSourceMillis: previous?.lastSourceMillis ?? null,
        windowStartMillis: Math.floor(nowMillis / windowMillis) * windowMillis,
        windowBaseline: baselineOf(),
        windowEmittedMillis: null,
      },
      note: null,
    }
  }

  const end = start + windowMillis
  if (nowMillis < end) return { sample: undefined, state: undefined, note: null }

  const nextStart = Math.floor(nowMillis / windowMillis) * windowMillis
  const roll = (): ComputedPointState => ({
    pointId: definition.id,
    accumulator: previous?.accumulator ?? null,
    lastSourceMillis: previous?.lastSourceMillis ?? null,
    windowStartMillis: nextStart,
    windowBaseline: baselineOf(),
    windowEmittedMillis: null,
  })

  // 同一个窗口已经产出过：例如窗口结束的那一轮被打断，下一轮再到这里。
  if (previous?.windowEmittedMillis === end) return { sample: undefined, state: roll(), note: null }

  const deltas = new Map<string, number | null>()
  let missing: string | null = null
  for (const [key, value] of resolved.values) {
    const base = previous?.windowBaseline?.[key]
    if (value === null || base === undefined) {
      deltas.set(key, null)
      missing ??= `点位 ${key} 在窗口起点没有取值`
      continue
    }
    deltas.set(key, value - base)
  }
  if (missing !== null) {
    return { sample: undefined, state: roll(), note: `窗口未产出：${missing}` }
  }

  const result = evaluateComputedExpression(definition.expression, deltas)
  if (result.value === null) {
    return {
      sample: undefined,
      state: { ...roll(), windowEmittedMillis: end },
      note: `窗口未产出：${result.error ?? '表达式没有结果'}`,
    }
  }
  return {
    sample: {
      propertyId: definition.id,
      key: definition.key,
      value: roundToPrecision(result.value, definition.precision),
      rawValue: null,
      quality: QUALITY_OF_RANK[resolved.rank] ?? 'BAD',
      // 窗口值的时刻是**窗口终点**，不是「现在」：图表按采样时刻落点，
      // 写 now 会让这个点漂到下一个窗口里去。
      sourceTimeMillis: end,
      ...(resolved.rank > 0 && resolved.reason !== null ? { error: resolved.reason } : {}),
    },
    state: { ...roll(), windowEmittedMillis: end },
    note: null,
  }
}

function sampleOf(
  definition: ComputedPointDefinition,
  value: number | null,
  quality: string,
  sourceTimeMillis: number,
  error: string | null,
): PropertySample {
  return {
    propertyId: definition.id,
    key: definition.key,
    value,
    rawValue: null,
    quality,
    sourceTimeMillis,
    ...(error === null ? {} : { error }),
  }
}

/**
 * 窗口点试算：按给定起点算一次「窗口到期」的结果。
 *
 * 与 {@link window} 同一口径：**先逐输入求差，再用差值求值**。所以
 * `DIV(累计电量, 累计水量)` 得到的是「电量差 ÷ 水量差」，不是「比值之差」。
 * 任一输入缺少起点值就整体不出数并说明缺哪一个——宁可空一格，也不拿 0 顶替。
 */
export function projectWindow(input: {
  readonly expression: ComputedExpression
  readonly current: ReadonlyMap<string, number | null>
  readonly baseline: Readonly<Record<string, number | null>>
  readonly precision?: number | null
}): { readonly value: number | null; readonly deltas: Readonly<Record<string, number | null>>; readonly error: string | null } {
  const deltas: Record<string, number | null> = {}
  let missing: string | null = null
  for (const key of collectExpressionKeys(input.expression)) {
    const now = input.current.get(key) ?? null
    const base = input.baseline[key] ?? null
    if (now === null || !Number.isFinite(now)) {
      deltas[key] = null
      missing ??= `点位 ${key} 当前没有取值`
      continue
    }
    if (base === null || !Number.isFinite(base)) {
      deltas[key] = null
      missing ??= `点位 ${key} 缺少窗口起点值`
      continue
    }
    deltas[key] = now - base
  }
  if (missing !== null) return { value: null, deltas, error: missing }
  const evaluated = evaluateComputedExpression(input.expression, new Map(Object.entries(deltas)))
  const value = evaluated.value
  if (value === null) return { value: null, deltas, error: evaluated.error ?? '表达式没有结果' }
  return { value: roundToPrecision(value, input.precision ?? null), deltas, error: null }
}

/** 表达式里引用到的键——`/test` 与写侧校验共用。 */
export function inputsOf(expression: ComputedExpression): readonly string[] {
  return collectExpressionKeys(expression)
}

/**
 * 积分点试算的外推：`增量 = 速率 ÷ 速率窗口秒数 × 模拟秒数`，`结果 = 已有累计 + 增量`。
 *
 * 与 {@link integral} 用同一个折算口径（速率都是「每 rateWindowSeconds 秒多少」），
 * 否则会出现「试算给一个数、真跑起来另一个数」这类最难排查的偏差。
 * 单独抽出来是为了能脱离数据库把边界穷举测到：速率正负、窗口为 0、精度收口。
 */
export function projectIntegral(input: {
  readonly rate: number
  readonly rateWindowSeconds?: number | null
  readonly durationSeconds: number
  readonly accumulator?: number | null
  readonly precision?: number | null
}): { readonly increment: number; readonly value: number } {
  const window = input.rateWindowSeconds !== null && input.rateWindowSeconds !== undefined && input.rateWindowSeconds > 0
    ? input.rateWindowSeconds
    : COMPUTED_DEFAULT_RATE_WINDOW_SECONDS
  const duration = Number.isFinite(input.durationSeconds) && input.durationSeconds > 0 ? input.durationSeconds : 0
  const increment = (input.rate / window) * duration
  const base = input.accumulator !== null && input.accumulator !== undefined && Number.isFinite(input.accumulator)
    ? input.accumulator
    : 0
  return { increment, value: roundToPrecision(base + increment, input.precision ?? null) }
}
