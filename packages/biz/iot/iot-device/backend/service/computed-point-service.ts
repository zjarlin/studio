/**
 * 计算点位的业务层：校验、增删改查，以及采集侧的「求值一次」。
 *
 * 校验集中在写侧，而不是只在页面上做——计算点还能从 HTTP 直调保存，而三种错误
 * 在现场都表现为「页面显示已保存、曲线永远没有值」：
 *
 * 1. 键与已有测点/计算点重名（样本的 `identifier` 撞了，读侧按 identifier 取值）；
 * 2. 引用了不存在的点位（采集时永远拿不到值，质量恒为 WAITING）；
 * 3. 计算点之间互为输入（环）：求值顺序不存在，两个点会互相等待。
 *
 * 三种都在这里拦成 400，并在文案里点出是哪个键。
 *
 * 归属校验复用 {@link AssemblyViewService.view}：它已经做了租户与归档判定，
 * 并且顺手给出装配里全部测点键——查重与「输入必须存在」都用它，不必再写第二条
 * 「这台设备有哪些点」的查询。
 */
import { businessError } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  COMPUTED_DEFAULT_RATE_WINDOW_SECONDS,
  COMPUTED_DEFAULT_WINDOW_SECONDS,
  COMPUTED_POINT_KEY_PATTERN,
  collectExpressionKeys,
  expressionDepth,
  type ComputedExpression,
  type ComputedInputValue,
  type ComputedPointDefinition,
  type ComputedPointDetail,
  type ComputedPointKind,
  type ComputedPointRow,
  type ComputedPointSaveInput,
  type ComputedPointState,
  type ComputedPointTestResult,
} from '../../shared/computed-point.ts'
import type { AssemblyView } from '../../shared/assembly.ts'
import { evaluateComputedExpression, parseComputedExpression } from './computed-expression.ts'
import { evaluateComputedPoints, projectIntegral, projectWindow, type ComputedEvaluation } from './computed-evaluation.ts'
import { AssemblyViewService } from './assembly-view-service.ts'
import { ComputedPointRepository } from './computed-point-repository.ts'

const KINDS: readonly ComputedPointKind[] = ['INSTANT', 'INTEGRAL', 'WINDOW']
/** 窗口长度的上下限：短于 10 秒的「窗口」实际是抖动，长于 31 天的窗口没人会等。 */
const MIN_WINDOW_SECONDS = 10
const MAX_WINDOW_SECONDS = 31 * 24 * 3600
/** 表达式最多引用这么多个输入；再多说明公式该拆成两个计算点。 */
const MAX_INPUTS = 16
/** 试算的模拟时长上限：7 天。再长的外推只是「速率不变」的假设，没有验证意义。 */
const MAX_SIMULATED_SECONDS = 7 * 24 * 3600

/** `POST /test` 的请求体：可给已保存的定义，也可给一份未保存的草稿。 */
export interface ComputedPointTestInput {
  readonly pointId?: string | null
  readonly kind?: string | null
  readonly expression?: unknown
  /** 用给定值覆盖输入（试算时不必等设备上报）。 */
  readonly values?: Readonly<Record<string, number | null>> | null
  readonly windowSeconds?: number | null
  readonly rateWindowSeconds?: number | null
  readonly precision?: number | null
  /** 窗口起点值（按点位键），见 {@link ComputedPointService.test}。 */
  readonly baseline?: Readonly<Record<string, number | null>> | null
  /** 模拟时长（秒），只对积分点生效，见 {@link ComputedPointService.test}。 */
  readonly durationSeconds?: number | null
}

@Single()
export class ComputedPointService {
  constructor(
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
    @inject(ComputedPointRepository) private readonly points: ComputedPointRepository,
  ) {}

  /** 列表页（按设备）。 */
  async list(
    deviceId: string,
    tenantId: string | null,
    query: { readonly keyword?: string | null; readonly pageNo?: number; readonly pageSize?: number },
  ): Promise<{ readonly list: readonly ComputedPointRow[]; readonly total: number }> {
    const view = await this.deviceView(deviceId, tenantId)
    return this.points.page({
      nodeId: view.nodeId,
      keyword: query.keyword ?? null,
      pageNo: query.pageNo ?? 1,
      pageSize: query.pageSize ?? 20,
    })
  }

  /** 详情：定义 + 最近一次产出（页面上的「当前值」就取这里）。 */
  async detail(deviceId: string, tenantId: string | null, pointId: string): Promise<ComputedPointDetail> {
    const view = await this.deviceView(deviceId, tenantId)
    const found = await this.points.detail(view.nodeId, pointId)
    if (found === null) throw businessError(404, '计算点不存在或不属于该设备')
    const definition = found.definition
    const latest = await this.points.latestOf(view.nodeId, [definition.key])
    const states = await this.points.statesOf([definition.id])
    const value = latest.get(definition.key)
    return {
      point: { ...rowOfDefinition(definition), updatedAtMillis: found.updatedAtMillis },
      expression: definition.expression,
      lastValue: value?.value ?? null,
      lastName: definition.key,
      lastQuality: value?.quality ?? null,
      lastSourceTimeMillis: value?.sourceTimeMillis ?? null,
      state: states.get(definition.id) ?? null,
    }
  }

  /** 新建或覆盖保存；返回保存后的详情。 */
  async save(
    deviceId: string,
    tenantId: string | null,
    input: ComputedPointSaveInput,
  ): Promise<ComputedPointDetail> {
    const view = await this.deviceView(deviceId, tenantId)
    const definition = await this.normalize(view, input)
    const pointId = input.id ?? ''
    if (pointId === '') {
      const tenant = tenantId ?? await this.points.tenantOfNode(view.nodeId)
      const id = await this.points.insert(definition, tenant)
      return this.detail(deviceId, tenantId, id)
    }
    const existing = await this.points.detail(view.nodeId, pointId)
    if (existing === null) throw businessError(404, '计算点不存在或不属于该设备')
    const expected = input.expectedRevision?.trim()
    if (expected !== undefined && expected !== '' && expected !== existing.definition.revision) {
      throw businessError(400, '计算点已被修改，请刷新后重试')
    }
    // 键是样本的事实码：改键等于让历史曲线断开，所以只允许改标题/公式/参数。
    if (existing.definition.key !== definition.key) throw businessError(400, '点位键不可修改，请新建计算点')
    await this.points.update({ ...definition, revision: nextRevision(existing.definition.revision) }, view.nodeId)
    return this.detail(deviceId, tenantId, pointId)
  }

  /** 删除：定义与状态一起删，历史样本保留（那是设备已经发生的事实）。 */
  async remove(deviceId: string, tenantId: string | null, pointId: string): Promise<{ readonly removed: boolean }> {
    const view = await this.deviceView(deviceId, tenantId)
    const removed = await this.points.remove(view.nodeId, pointId)
    if (!removed) throw businessError(404, '计算点不存在或不属于该设备')
    return { removed }
  }

  /**
   * 试算：不落库、不推进状态，只回答「按现在的输入值算出来是多少」。
   *
   * `values` 可以覆盖输入，用来演示「流量翻倍泵效率怎么变」，也让配置者在设备
   * 停着的时候就能验证公式。
   */
  async test(
    deviceId: string,
    tenantId: string | null,
    input: ComputedPointTestInput,
  ): Promise<ComputedPointTestResult> {
    const view = await this.deviceView(deviceId, tenantId)
    const saved = input.pointId === null || input.pointId === undefined || input.pointId === ''
      ? null
      : await this.points.detail(view.nodeId, input.pointId)
    if (saved === null && input.expression === undefined) {
      throw businessError(400, '请提供 pointId 或 expression')
    }
    const definition: ComputedPointDefinition = saved === null
      ? draftOf(input)
      : {
        ...saved.definition,
        ...(input.expression === undefined ? {} : { expression: expressionOrThrow(input.expression) }),
      }
    const overrides = input.values ?? {}
    const keys = [...new Set([...definition.inputs, ...Object.keys(overrides)])]
    const latest = new Map(await this.points.latestOf(view.nodeId, keys))
    for (const [key, value] of Object.entries(overrides)) {
      latest.set(key, { value: value === null ? null : Number(value), quality: 'OK', sourceTimeMillis: Date.now() })
    }
    const states = saved === null ? new Map<string, ComputedPointState>() : await this.points.statesOf([saved.definition.id])
    const evaluation = evaluateComputedPoints({
      definitions: [definition],
      latest,
      states,
      nowMillis: Date.now(),
    })
    const sample = evaluation.samples[0]
    const sources = definition.inputs.map((key) => {
      const value: ComputedInputValue | undefined = latest.get(key)
      return {
        key,
        value: value?.value ?? null,
        quality: value?.quality ?? 'WAITING',
        sourceTimeMillis: value?.sourceTimeMillis ?? null,
      }
    })
    const lastState = saved === null ? undefined : states.get(saved.definition.id)
    // 积分点的输出是「从基准时刻累加到现在的总量」，没有时间跨度就只能是当前累计
    // （新点首轮只建基准，所以恒为 0）。给了模拟时长就改答外推值：
    //   增量 = 瞬时速率 ÷ 速率窗口秒数 × 模拟秒数；结果 = 已有累计 + 增量。
    const simulatedSeconds = simulatedDurationOf(definition.kind, input.durationSeconds)
    let rate: number | null = null
    let increment: number | null = null
    let rateWindowSeconds: number | null = null
    let deltas: Record<string, number | null> | null = null
    let produced = sample?.value
    if (definition.kind === 'WINDOW' && input.baseline !== null && input.baseline !== undefined && Object.keys(input.baseline).length > 0) {
      // 窗口点给了起点值：按「当前值 − 起点值」算一次到期结果，不落状态。
      const currentValues = new Map<string, number | null>()
      for (const [key, source] of latest) currentValues.set(key, source.value)
      const projection = projectWindow({
        expression: definition.expression,
        current: currentValues,
        baseline: input.baseline,
        precision: definition.precision,
      })
      produced = projection.value
      deltas = { ...projection.deltas }
      if (projection.error !== null) {
        return {
          value: null,
          error: projection.error,
          sources,
          state: lastState ?? null,
          rate,
          increment,
          rateWindowSeconds,
          simulatedSeconds,
          deltas,
        }
      }
    }
    if (simulatedSeconds !== null) {
      const values = new Map<string, number | null>()
      for (const [key, source] of latest) values.set(key, source.value)
      const evaluated = evaluateComputedExpression(definition.expression, values)
      const raw = evaluated.value
      rate = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
      if (rate !== null) {
        rateWindowSeconds = definition.rateWindowSeconds ?? COMPUTED_DEFAULT_RATE_WINDOW_SECONDS
        const projection = projectIntegral({
          rate,
          rateWindowSeconds,
          durationSeconds: simulatedSeconds,
          accumulator: lastState?.accumulator ?? null,
          precision: definition.precision,
        })
        increment = projection.increment
        produced = projection.value
      } else {
        produced = null
      }
    }
    return {
      value: typeof produced === 'number' && Number.isFinite(produced) ? produced : null,
      error: sample?.error ?? evaluation.notes[0] ?? null,
      sources,
      state: lastState ?? null,
      rate,
      increment,
      rateWindowSeconds,
      simulatedSeconds,
      deltas,
    }
  }

  /**
   * 采集侧入口：读定义、读输入、读状态，算一轮。
   *
   * 返回 `null` 表示这台设备没有计算点——调用方据此跳过整段逻辑（连日志都不打），
   * 让「没用这个功能的设备」的行为与实现本功能之前**逐字一致**。
   *
   * `sourceIntervalMillis` 是这台设备源测点的采集周期（各连接 `intervalMillis` 的最大值），
   * 只用于推算过期判据的默认值：源测点 60 秒采一次，就不能按 5 秒求值节拍判 30 秒过期，
   * 否则每个周期的后半段都会刷「已过期」、计算点长期停在 `STALE`。
   */
  async evaluate(
    nodeId: string,
    nowMillis: number,
    intervalMillis: number,
    sourceIntervalMillis: number | null = null,
  ): Promise<ComputedEvaluation | null> {
    const definitions = await this.points.definitions(nodeId, true)
    if (definitions.length === 0) return null
    const keys = [...new Set(definitions.flatMap((definition) => definition.inputs))]
    const latest = await this.points.latestOf(nodeId, keys)
    const states = await this.points.statesOf(definitions.map((definition) => definition.id))
    return evaluateComputedPoints({ definitions, latest, states, nowMillis, intervalMillis, sourceIntervalMillis })
  }

  private async deviceView(deviceId: string, tenantId: string | null): Promise<AssemblyView> {
    return this.views.view('device', deviceId, tenantId)
  }

  /**
   * 把请求体收敛成一条可落库的定义，并把所有「会在现场静默失败」的配置挡在保存上。
   */
  private async normalize(view: AssemblyView, input: ComputedPointSaveInput): Promise<ComputedPointDefinition> {
    const key = String(input.key ?? '').trim()
    if (!COMPUTED_POINT_KEY_PATTERN.test(key)) {
      throw businessError(400, `点位键不合法：${key}；须以字母或下划线开头，只含字母、数字、_ . -`)
    }
    const title = String(input.title ?? '').trim()
    if (title === '') throw businessError(400, '点位名称不能为空')
    const kind = String(input.kind ?? '').trim().toUpperCase() as ComputedPointKind
    if (!KINDS.includes(kind)) throw businessError(400, `不支持的计算类型：${input.kind}`)

    const expression = expressionOrThrow(input.expression)
    const inputs = collectExpressionKeys(expression)
    if (inputs.length === 0) throw businessError(400, '表达式至少要引用一个测点')
    if (inputs.length > MAX_INPUTS) throw businessError(400, `表达式最多引用 ${MAX_INPUTS} 个测点`)

    const measurementKeys = new Set(view.configuration.properties.map((property) => property.key))
    const pointId = input.id ?? ''
    const others = (await this.points.definitions(view.nodeId, false)).filter((item) => item.id !== pointId)
    const computedKeys = new Set(others.map((item) => item.key))
    if (computedKeys.has(key)) throw businessError(400, `点位键已存在：${key}`)
    if (measurementKeys.has(key)) throw businessError(400, `点位键与已有测点重名：${key}`)
    for (const referenced of inputs) {
      if (referenced === key) throw businessError(400, `表达式不能引用自身：${key}`)
      if (!measurementKeys.has(referenced) && !computedKeys.has(referenced)) {
        throw businessError(400, `表达式引用的点位不存在：${referenced}`)
      }
    }
    assertAcyclic(key, inputs, others)

    const windowSeconds = kind === 'WINDOW'
      ? positiveOr(input.windowSeconds, COMPUTED_DEFAULT_WINDOW_SECONDS, '窗口长度')
      : null
    const rateWindowSeconds = kind === 'INTEGRAL'
      ? positiveOr(input.rateWindowSeconds, COMPUTED_DEFAULT_RATE_WINDOW_SECONDS, '速率窗口')
      : null
    if (windowSeconds !== null && (windowSeconds < MIN_WINDOW_SECONDS || windowSeconds > MAX_WINDOW_SECONDS)) {
      throw businessError(
        400,
        `窗口长度须在 ${MIN_WINDOW_SECONDS} 秒到 ${MAX_WINDOW_SECONDS} 秒之间`,
      )
    }

    return {
      // 新建时 id 由数据库生成，这里留空串；`insert` 不使用它。
      id: pointId,
      nodeId: view.nodeId,
      deviceId: view.owner.id,
      key,
      title,
      kind,
      expression,
      inputs,
      unit: blankToNull(input.unit),
      precision: precisionOrNull(input.precision),
      windowSeconds,
      rateWindowSeconds,
      staleMillis: positiveOrNull(input.staleMillis),
      historyPrecision: positiveOrNull(input.historyPrecision),
      enabled: input.enabled !== false,
      revision: '0',
    }
  }
}

/** 定义版本自增。与 `assembly-write-service.ts` 的 `nextRevision` 同一语义。 */
function nextRevision(current: string): string {
  try {
    return (BigInt(current) + 1n).toString()
  } catch {
    return '1'
  }
}

function expressionOrThrow(value: unknown): ComputedExpression {
  try {
    return parseComputedExpression(value)
  } catch (error) {
    throw businessError(400, error instanceof Error ? error.message : '表达式格式不正确')
  }
}

/** 草稿试算：不必先保存，字段缺省按各类型的默认值补齐。 */
function draftOf(input: ComputedPointTestInput): ComputedPointDefinition {
  const kind = (String(input.kind ?? 'INSTANT').trim().toUpperCase() || 'INSTANT') as ComputedPointKind
  const expression = expressionOrThrow(input.expression)
  return {
    id: 'draft',
    nodeId: '',
    deviceId: null,
    key: 'draft',
    title: '试算',
    kind: KINDS.includes(kind) ? kind : 'INSTANT',
    expression,
    inputs: collectExpressionKeys(expression),
    unit: null,
    precision: precisionOrNull(input.precision),
    windowSeconds: kind === 'WINDOW' ? positiveOr(input.windowSeconds, COMPUTED_DEFAULT_WINDOW_SECONDS, '窗口长度') : null,
    rateWindowSeconds: kind === 'INTEGRAL'
      ? positiveOr(input.rateWindowSeconds, COMPUTED_DEFAULT_RATE_WINDOW_SECONDS, '速率窗口')
      : null,
    staleMillis: null,
    historyPrecision: null,
    enabled: true,
    revision: '0',
  }
}

/**
 * 环检测：沿「计算点 → 它引用的计算点」走，走回起点就是环。
 *
 * 只在计算点之间查环：引用普通测点不可能成环（测点不引用任何人）。
 */
function assertAcyclic(
  key: string,
  inputs: readonly string[],
  others: readonly ComputedPointDefinition[],
): void {
  const edges = new Map<string, readonly string[]>()
  for (const definition of others) edges.set(definition.key, definition.inputs)
  edges.set(key, inputs)
  const visiting = new Set<string>()
  const done = new Set<string>()
  const walk = (current: string): void => {
    if (done.has(current)) return
    if (visiting.has(current)) throw businessError(400, `计算点之间存在循环引用：${current}`)
    visiting.add(current)
    for (const next of edges.get(current) ?? []) {
      if (edges.has(next)) walk(next)
    }
    visiting.delete(current)
    done.add(current)
  }
  walk(key)
}

function positiveOr(value: number | null | undefined, fallback: number, label: string): number {
  if (value === null || value === undefined) return fallback
  if (!Number.isFinite(value) || value <= 0) throw businessError(400, `${label}必须是正数`)
  return Math.round(value)
}

function positiveOrNull(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value)
}

/**
 * 试算的模拟时长：只有积分点有意义（其它语义的输出与经过多久无关），
 * 给了就夹到 `[1, 7 天]`，没给返回 `null` 表示「按当前这一轮算」。
 */
function simulatedDurationOf(kind: ComputedPointKind, value: number | null | undefined): number | null {
  if (kind !== 'INTEGRAL') return null
  if (value === null || value === undefined) return null
  if (!Number.isFinite(value) || value <= 0) throw businessError(400, '模拟时长必须是正数（秒）')
  return Math.min(Math.round(value), MAX_SIMULATED_SECONDS)
}

function precisionOrNull(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (!Number.isInteger(value) || value < 0 || value > 6) throw businessError(400, '小数位须为 0 到 6 的整数')
  return value
}

function blankToNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function rowOfDefinition(definition: ComputedPointDefinition): ComputedPointRow {
  return {
    id: definition.id,
    deviceId: definition.deviceId,
    key: definition.key,
    title: definition.title,
    kind: definition.kind,
    unit: definition.unit,
    precision: definition.precision,
    windowSeconds: definition.windowSeconds,
    rateWindowSeconds: definition.rateWindowSeconds,
    staleMillis: definition.staleMillis,
    historyPrecision: definition.historyPrecision,
    enabled: definition.enabled,
    revision: definition.revision,
    inputs: definition.inputs,
    updatedAtMillis: null,
  }
}
