/**
 * 已提交事件的持久补扫。
 *
 * ## 解决哪个窗口
 *
 * `RuntimeTelemetryStore.appendObservedEvent()` 在事务提交后才发进程内总线；
 * 进程在提交与总线派发之间崩溃时，事件行已经存在，规则却没有跑过。事务内的
 * 版本级账本只能证明「某条规则版本成功过」，不能证明「这条事件已经被派发过」，
 * 所以启动恢复必须从 `iot_observed_event` 本身重放。
 *
 * ## 边界
 *
 * - 只发现最近 `lookbackMillis` 内的新事件，避免一次启动把整张事件表全读回内存；
 * - 发现游标是 `iot_observed_event.id`，跨重启稳定且单调递增；
 * - 失败与租约延后的事件编号单独放进进程内集合，下一轮按编号精确重试；
 * - 每轮重试与新发现各用一次 `batchSize`，一条永久失败的事件不会占满发现窗口，
 *   后续事件仍能持续进入派发；
 * - 多实例同时扫描是允许的：重放仍走 `RuleEventDispatcher`，真正的去重
 *   在 `iot_rule_event_consume` 的版本级 claim。
 *
 * 这不是「所有已提交事件必然最终被消费」的完整保证：事件行被清理、扫描窗口
 * 配置过短、进程重启后失败编号集合丢失、或规则在事件发生之后才发布，都不会被
 * 这里补回来。它只把崩溃窗口从「必定丢」缩小到「窗口内会被补扫」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOptions,
  type QueryPredicateBuilder,
} from '@zjarlin/tgm-ext/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import type { RuleEventDispatchResult, RuleObservedEvent } from './rule-event-dispatcher.ts'
import { RuleEventDispatcher } from './rule-event-dispatcher.ts'

/** 与采集侧同一张事件表；bigint 由 `queries()` 投影成十进制文本。 */
const OBSERVED_EVENT = 'IotObservedEvent'

/** 补扫实际消费的列；投影交给 `queries()`，编号与时间列由它按描述符保真读取。 */
const OBSERVED_EVENT_PROPERTIES = [
  'id', 'deviceNodeId', 'tenantId', 'interactionKey', 'source', 'sourceTime', 'receivedAt', 'data',
] as const

export interface RuleEventReplayOptions {
  /** 回看时长；只用于发现 `received_at >= now - lookback` 的新事件。 */
  readonly lookbackMillis: number
  /** 每条通道单轮最多读回多少条事件。 */
  readonly batchSize: number
}

export interface RuleEventReplayTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 因另一个实例持有未过期租约而本轮延后的版本数；只在大于 0 时出现。 */
  readonly deferred?: number
  /** 本轮处理的事件数；重试通道与新发现通道合计最多 `2 * batchSize`。 */
  readonly replayed: number
}

export const DEFAULT_RULE_EVENT_REPLAY_OPTIONS: RuleEventReplayOptions = {
  lookbackMillis: 10 * 60 * 1000,
  batchSize: 500,
}

/** 补扫节奏：比采集周期慢，避免每个 tick 都抢同一批事件。 */
export const RULE_EVENT_REPLAY_INTERVAL_MILLIS = 60_000

@Single()
export class RuleEventReplayScanner {
  private timer: ReturnType<typeof setInterval> | undefined
  private running = false
  private current: Promise<RuleEventReplayTickResult> | undefined
  private onError: ((error: unknown) => void) | undefined
  /**
   * 本实例已经发现的最后一个事件编号。
   *
   * 启动后第一轮按回看窗口发现事件，之后只发现更大的编号。只要读取成功，游标就
   * 推进到最后一条读回的事件，与这些事件是否派发成功无关：派发失败由下面的编号
   * 集合精确重试，不能让一条持久失败的事件把发现位置永久钉住。
   */
  private lastScannedId: string | null = null
  /**
   * 已发现但尚未完成派发的事件编号。
   *
   * 失败、事件级异常与租约延后都进入这里。下一轮按 `id` 的 `oneOf` 谓词精确
   * 重读，不再用「首条失败编号」的闭区间扫回整段。集合只活在进程内，重启后的
   * 恢复边界仍由回看窗口承担。
   */
  private readonly pendingEventIds = new Set<string>()
  /**
   * 重试通道下一轮从哪个编号之后开始取。
   *
   * 失败事件超过 `batchSize` 时，如果每轮都取排序后的固定前缀，最前面的永久
   * 失败事件会占满配额，后面的失败事件永远得不到重试。游标让重试窗口环形轮转；
   * `null` 表示从最小编号开始。
   */
  private nextRetryAfterId: string | null = null

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    @inject(RuleEventDispatcher) private readonly dispatcher: RuleEventDispatcher,
  ) {}

  /**
   * 启动补扫：每 `intervalMillis` 扫一次，第一次立即执行。
   *
   * 定时器回调先把 Promise 收进 `current`，`dispose()` 会等它落定后再关闭数据库。
   */
  start(options: RuleEventReplayOptions, intervalMillis: number, onError?: (error: unknown) => void): void {
    if (this.timer !== undefined) return
    this.onError = onError
    void this.runTick(options)
    this.timer = setInterval(() => {
      void this.runTick(options)
    }, intervalMillis)
  }

  /** 停止定时器并等待在途一轮收尾；重复调用共享同一结论。 */
  dispose(): Promise<void> {
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    this.onError = undefined
    const current = this.current
    return current === undefined ? Promise.resolve() : current.then(() => undefined)
  }

  private async runTick(options: RuleEventReplayOptions): Promise<void> {
    if (this.running) return
    this.running = true
    const current = this.tick(options)
    this.current = current
    try {
      await current
    } catch (error) {
      this.reportError(error)
    } finally {
      this.running = false
      if (this.current === current) this.current = undefined
    }
  }

  /**
   * 执行一轮补扫。
   *
   * 重试通道按失败编号的 `oneOf` 精确读取，发现通道按时间窗或严格大于游标读取；
   * 两条通道各自受 `batchSize` 限制。发现读取成功后立即推进游标，之后逐条派发，
   * 这样某条事件持续失败时，后续新事件仍能在同一轮或下一轮进入规则。
   */
  async tick(
    options: RuleEventReplayOptions = DEFAULT_RULE_EVENT_REPLAY_OPTIONS,
  ): Promise<RuleEventReplayTickResult> {
    if (!Number.isSafeInteger(options.batchSize) || options.batchSize <= 0) {
      throw new RangeError(`补扫批次必须是正整数：${String(options.batchSize)}`)
    }
    if (!Number.isSafeInteger(options.lookbackMillis) || options.lookbackMillis <= 0) {
      throw new RangeError(`补扫回看时长必须是正整数：${String(options.lookbackMillis)}`)
    }
    // 时间下界的参数形状必须跟方言走：PG 的 `received_at` 是 `timestamptz`，绑 ISO
    // 字符串；sql.js 写的是整数毫秒，绑字符串会按亲和性比较出错误区间。
    const since = this.db.dialect() === 'sqlite'
      ? Date.now() - options.lookbackMillis
      : new Date(Date.now() - options.lookbackMillis).toISOString()
    const retryIds = this.retryIds(options.batchSize)
    let firstError: { readonly error: unknown } | null = null
    let retryReadSucceeded = retryIds.length === 0
    let retryRows: readonly Record<string, unknown>[] = []
    if (retryIds.length > 0) {
      const retryFilters: FieldFilter[] = [{ kind: 'oneOf', property: 'id', value: retryIds }]
      try {
        retryRows = await this.readRows({ filters: retryFilters }, options.batchSize)
        retryReadSucceeded = true
      } catch (error) {
        firstError = { error }
      }
    }
    // 重试查询失败不能阻断新事件发现；失败编号仍在集合里，下一轮继续重试。
    if (retryReadSucceeded) {
      const returnedIds = new Set(retryRows.map((row) => text(row.id)))
      for (const id of retryIds) {
        if (!returnedIds.has(id)) this.pendingEventIds.delete(id)
      }
    }

    const cursor = this.lastScannedId
    const discoveryQuery: Pick<QueryOptions, 'filters' | 'where'> = cursor === null
      ? { filters: [{ kind: 'gte', property: 'receivedAt', value: since }] }
      : { where: greaterThan('id', cursor) }
    let discoveryRows: readonly Record<string, unknown>[] = []
    try {
      discoveryRows = await this.readRows(discoveryQuery, options.batchSize)
      // 读取成功即推进发现游标。派发结果只决定哪些编号进入重试集合，不能反过来
      // 阻止后续新事件被发现。
      const lastId = text(discoveryRows[discoveryRows.length - 1]?.id)
      if (lastId !== '') this.lastScannedId = lastId
    } catch (error) {
      firstError ??= { error }
    }

    const eventsById = new Map<string, RuleObservedEvent>()
    for (const row of [...retryRows, ...discoveryRows]) {
      const event = eventOf(row)
      if (!eventsById.has(event.eventId)) eventsById.set(event.eventId, event)
    }
    const events = [...eventsById.values()]
    let dispatched: RuleEventDispatchResult = { scanned: 0, executed: 0, failed: 0 }
    if (events.length > 0) {
      try {
        dispatched = await this.dispatchEach(events)
      } catch (error) {
        firstError ??= { error }
      }
    }
    // 一条事件或一次读取失败都不能隐藏其它已经完成的派发；处理后仍把首个错误
    // 交还给调用方，定时器路径由 `runTick()` 写诊断。
    if (firstError !== null) throw firstError.error
    return { ...dispatched, replayed: events.length }
  }

  /**
   * 按十进制长度与字典序取环形窗口内的一批失败编号，全程不经过 `Number()`。
   *
   * 从 `nextRetryAfterId` 之后的第一个编号开始；越过末尾则回绕到最小者。选完
   * 后把游标推进到本批最后一条，保证下一轮从尚未尝试的编号继续。
   */
  private retryIds(limit: number): string[] {
    const sorted = [...this.pendingEventIds].sort(compareDecimalIds)
    if (sorted.length === 0) return []
    const cursor = this.nextRetryAfterId
    let start = 0
    if (cursor !== null) {
      const found = sorted.findIndex((id) => compareDecimalIds(id, cursor) > 0)
      start = found < 0 ? 0 : found
    }
    const selected: string[] = []
    for (let offset = 0; offset < Math.min(limit, sorted.length); offset += 1) {
      selected.push(sorted[(start + offset) % sorted.length]!)
    }
    this.nextRetryAfterId = selected[selected.length - 1] ?? null
    return selected
  }

  /** 用 `queries()` 按编号升序读取一批事件，两条通道共用同一份投影与排序。 */
  private readRows(
    predicates: Pick<QueryOptions, 'filters' | 'where'>,
    limit: number,
  ): Promise<Record<string, unknown>[]> {
    return this.db.queries<Record<string, unknown>>(OBSERVED_EVENT, OBSERVED_EVENT_PROPERTIES).range({
      ...predicates,
      orders: [{ property: 'id', direction: 'asc' }],
      limit,
    })
  }

  /**
   * 逐条派发，确保能按事件编号判断失败与延后。
   *
   * `RuleEventDispatcher.replayObserved()` 已经把正常的事件级异常折叠成 `failed`，
   * 但补扫不能依赖这一层永远不抛：这里仍按单条事件隔离，先处理完整批，再把首个
   * 异常交还调用方。成功事件从重试集合移除，失败与延后事件保留。
   */
  private async dispatchEach(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
    let scanned = 0
    let executed = 0
    let failed = 0
    let deferred = 0
    let firstError: { readonly error: unknown } | null = null
    for (const event of events) {
      try {
        const result = await this.dispatchEvent(event)
        scanned += result.scanned
        executed += result.executed
        failed += result.failed
        deferred += result.deferred ?? 0
      } catch (error) {
        firstError ??= { error }
        failed += 1
      }
    }
    if (firstError !== null) throw firstError.error
    return { scanned, executed, failed, ...(deferred > 0 ? { deferred } : {}) }
  }

  /** 单条事件派发并同步重试集合；返回结果不含异常，异常交给批处理继续下一条。 */
  private async dispatchEvent(event: RuleObservedEvent): Promise<RuleEventDispatchResult> {
    try {
      const result = await this.dispatcher.replayObserved([event], (error) => {
        this.reportError(error)
      })
      if (result.failed === 0 && (result.deferred ?? 0) === 0) {
        this.pendingEventIds.delete(event.eventId)
      } else {
        this.pendingEventIds.add(event.eventId)
      }
      return result
    } catch (error) {
      this.pendingEventIds.add(event.eventId)
      throw error
    }
  }

  /** 诊断回调自身失败不能把已经处理的批次重新炸掉。 */
  private reportError(error: unknown): void {
    try {
      this.onError?.(error)
    } catch {
      // 见上。
    }
  }
}

/**
 * `id > value`。
 *
 * `FieldFilter` 只有闭区间 `gte` / `lte`，发现游标必须是严格大于，否则每轮都会把
 * 上一次最后一条再发现一遍。取列按模型属性名，拼错时显式失败而不是静默 0 行。
 */
function greaterThan(property: string, value: string): QueryPredicateBuilder {
  return (table) => {
    const column = table[property] as { gt?: (bound: unknown) => unknown } | undefined
    if (column === undefined || typeof column.gt !== 'function') {
      throw new Error(`iot-alert: 模型没有属性 "${property}"，无法构造补扫游标。`)
    }
    return column.gt(value) as never
  }
}

/** 十进制编号比较：先比有效位数，再按同长度字典序，避免 19 位编号经过 number。 */
function compareDecimalIds(left: string, right: string): number {
  if (left.length !== right.length) return left.length - right.length
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * 把 `iot_observed_event` 读回一行转成派发事件。
 *
 * `source_time` / `received_at` 在 PG 交 `Date`、SQLite 交毫秒整数，统一成
 * 毫秒；`tenant_id` / `device_node_id` 由 `queries()` 投影成文本，19 位编号
 * 不经过 JS number。`data` 在 PG 已是对象，SQLite 是 JSON 文本。
 */
function eventOf(row: Record<string, unknown>): RuleObservedEvent {
  return {
    eventId: text(row.id),
    nodeId: text(row.deviceNodeId),
    deviceId: '',
    tenantId: row.tenantId === null || row.tenantId === undefined ? null : text(row.tenantId),
    key: text(row.interactionKey),
    source: text(row.source),
    sourceTimeMillis: epochMillis(row.sourceTime),
    receivedAtMillis: epochMillis(row.receivedAt) ?? 0,
    data: jsonValue(row.data),
  }
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function epochMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    const millis = value.getTime()
    return Number.isNaN(millis) ? null : millis
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value).trim()
  if (text.length === 0) return null
  // `queries()` 对 `readAs: 'text'` 的列做 `cast(... as text)`：SQLite 的毫秒
  // 时间列到这里是 `"1900000000000"`，不是 ISO 文本。`Date.parse()` 对这种纯
  // 十进制串给 `NaN`，会把 `sourceTimeMillis` 吞成 null、`receivedAtMillis`
  // 退成 0。先认十进制毫秒，再回落到 ISO / 日期文本。
  if (/^\d+$/.test(text)) {
    const millis = Number(text)
    return Number.isSafeInteger(millis) ? millis : null
  }
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

/**
 * `data` 的 JSON 保真读取。
 *
 * 这里刻意不用 `JSON.parse` 的默认路径：它会把 19 位整数折成 number。采集侧
 * 写入前用 `stringifyEventData()` 保留了原文，读回时也走 `parseJsonPreservingNumbers()`。
 * 但这条扫描路径只消费规则事实，规则求值器本身会按十进制文本比较，因此这里
 * 直接复用 `@zjarlin/platform-wire/backend` 的保真解析即可。
 */
function jsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null
  try {
    return parseJsonPreservingNumbers(value)
  } catch {
    return value
  }
}
