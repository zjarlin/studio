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
 * ## 为什么不用编号游标
 *
 * PostgreSQL 的 identity 编号在事务提交前分配，提交可见顺序不等于编号顺序。
 * 事务 A 取得 100 后晚提交、事务 B 取得 101 先提交时，`id > 101` 会永久越过
 * 100。这里改查 `rule_dispatched_at IS NULL`：派发成功后才条件写入标记，
 * 晚提交的小编号、进程重启和总线丢失都由数据库状态恢复，不依赖进程内游标。
 *
 * ## 不饿死后续事件
 *
 * 每轮先取一批 `id > lastBatchEnd` 的未派发事件，取不到再从最小编号回绕。
 * 永久失败事件留在进程内待重试集合，下一轮有限重试；集合按批次规模有界，
 * 淘汰只释放内存，不写完成标记，数据库发现通道仍能再次读回。发现通道的游标
 * 只用于环形遍历，不把「读过」误当成「已派发」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryPredicateBuilder,
} from '@zjarlin/grm-db/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { markObservedEventDispatched } from './observed-event-dispatch-state.ts'
import type { RuleEventDispatchResult, RuleObservedEvent } from './rule-event-dispatcher.ts'
import { RuleEventDispatcher } from './rule-event-dispatcher.ts'

/** 与采集侧同一张事件表；bigint 由 `queries()` 投影成十进制文本。 */
const OBSERVED_EVENT = 'IotObservedEvent'

/**
 * 补扫实际消费的列；投影交给 `queries()`，编号与时间列由它按描述符保真读取。
 *
 * `ruleDispatchedAt` 只用于 WHERE 判断，不进投影。PG 的 `timestamptz` 经普通读取
 * 会变成 `Date`，而补扫只关心它是否为空；把状态列排除在响应之外，既少读一列，
 * 也避免把查询状态混进派发事件的载荷。
 */
const OBSERVED_EVENT_PROPERTIES = [
  'id', 'deviceNodeId', 'tenantId', 'interactionKey', 'source', 'sourceChannel', 'sourceTime', 'receivedAt', 'data',
] as const

/** 权威的未派发条件；结构化判据让 SQL 端口与各层查询桩都能逐项解释。 */
const PENDING_EVENT_FILTER: FieldFilter = { kind: 'isNull', property: 'ruleDispatchedAt' }

export interface RuleEventReplayOptions {
  /**
   * 兼容既有配置的保留项。
   *
   * 持久派发标记改为权威判据后，补扫不再按接收时间丢弃事件：晚提交或
   * 进程重启前尚未完成的派发都会恢复。保留字段以避免宿主配置断裂，但解析
   * 与定时器不再用它筛选。
   *
   * 没有匹配的当前已发布 EVENT 版本时，零失败评估同样写完成标记；已经结束的
   * 历史事件不会因之后发布的新规则被追溯执行，也不会永久占用补扫池。
   */
  readonly lookbackMillis: number
  /** 单轮最多读回的未派发事件数。 */
  readonly batchSize: number
  /**
   * 进程内失败事件重试缓存的上限，必须不小于 `batchSize`。
   *
   * 缺省为 `batchSize` 的 8 倍且至少 128。永久失败不能占满进程内存；超出上限时
   * 淘汰最早进入缓存的编号，数据库中的未派发状态与发现通道负责再次恢复。
   */
  readonly retryCacheSize?: number
}

export interface RuleEventReplayTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 因另一个实例持有未过期租约而本轮延后的版本数；只在大于 0 时出现。 */
  readonly deferred?: number
  /** 本轮处理的事件数。 */
  readonly replayed: number
}

export const DEFAULT_RULE_EVENT_REPLAY_OPTIONS: RuleEventReplayOptions = {
  lookbackMillis: 10 * 60 * 1000,
  batchSize: 500,
}

/** 补扫节奏：比采集周期慢，避免每个 tick 都抢同一批事件。 */
export const RULE_EVENT_REPLAY_INTERVAL_MILLIS = 60_000

/**
 * 连续满批后强制回绕的批次数。
 *
 * 只在“其后取不到待派发行”时回绕，会在持续高速写入下无限推迟更小编号：
 * 每轮都能取到更大编号，向前游标便永远到不了表尾。连续 16 个满批后主动从
 * 最小未派发编号重扫，使晚提交的小编号在流量不断时也最多等待约 16 个批次，
 * 不会因新流量持续存在而永久饿死。
 */
const PENDING_WRAP_AFTER_FULL_BATCHES = 16

/** 热重试缓存默认覆盖的批次数；给暂态故障留出多轮重试窗口。 */
const RETRY_CACHE_BATCH_MULTIPLIER = 8

/** 小批次配置下的最低缓存容量，避免每次发现都立即淘汰刚进入的编号。 */
const RETRY_CACHE_MIN_SIZE = 128

@Single()
export class RuleEventReplayScanner {
  private timer: ReturnType<typeof setInterval> | undefined
  private running = false
  private current: Promise<RuleEventReplayTickResult> | undefined
  private onError: ((error: unknown) => void) | undefined
  /**
   * 本轮发现通道的环形位置。
   *
   * `null` 表示从最小未派发编号开始。取到一批后推进到批末编号；若其后没有
   * 未派发行则回绕。它只保证永久失败行不会永远占住首屏，不承担持久恢复。
   */
  private nextPendingAfterId: string | null = null
  /** 连续读取满批的次数；达到上限即使后面仍有行也强制回绕。 */
  private pendingFullBatches = 0
  /**
   * 已发现但尚未完成派发的事件编号。
   *
   * 失败、事件级异常与租约延后都进入这里。下一轮按 `id` 的 `oneOf` 谓词精确
   * 重读，避免「首条失败行」把整段闭区间反复读回。集合只活在进程内且受
   * `retryCacheSize` 约束，重启或淘汰后由 `rule_dispatched_at IS NULL` 从数据库
   * 重新发现。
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
    const current = this.current
    if (current === undefined) {
      this.onError = undefined
      return Promise.resolve()
    }
    // 本轮失败已由 runTick 交给 onError；这里只等待工作结束，不能把已经上报的
    // 错误再抛给清理流程，否则宿主会跳过后续的事件 drain 与连接关闭。
    return current.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      // 在途轮次结束前保留错误回调，避免 dispose 与读取失败竞态时吞掉诊断；
      // 轮次结束后再释放引用。
      if (this.current === undefined) this.onError = undefined
    })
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
   * 失败编号重试与未派发发现各受一次 `batchSize` 限制。发现通道用环形游标
   * 轮转未派发行；成功派发后再条件写入 `rule_dispatched_at`，失败与 deferred
   * 保持 NULL，下一轮仍能从数据库发现。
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
    const retryCacheSize = this.retryCacheSizeOf(options)
    this.prunePending(retryCacheSize)

    let firstError: { readonly error: unknown } | null = null
    const retryIds = this.retryIds(options.batchSize)
    let retryRows: readonly Record<string, unknown>[] = []
    if (retryIds.length > 0) {
      try {
        retryRows = await this.readByIds(retryIds)
        // 事件行可能被清理、或另一个实例已先行完成。已不存在的编号若继续留在
        // 重试集合里，会永久占用有限的重试窗口；读回结果中没有的编号应当移除。
        // 仍存在但已由其它实例标记完成的行保留本轮重试，由规则账本负责版本级去重。
        const returnedIds = new Set(retryRows.map((row) => text(row.id)))
        for (const id of retryIds) {
          if (!returnedIds.has(id)) this.pendingEventIds.delete(id)
        }
      } catch (error) {
        firstError = { error }
      }
    }

    let discoveryRows: readonly Record<string, unknown>[] = []
    try {
      const wrapPendingCursor = this.nextPendingAfterId !== null
        && this.pendingFullBatches >= PENDING_WRAP_AFTER_FULL_BATCHES
      discoveryRows = await this.readPending(options.batchSize, wrapPendingCursor ? null : this.nextPendingAfterId)
      if (wrapPendingCursor) {
        this.nextPendingAfterId = null
        this.pendingFullBatches = 0
      }
      if (discoveryRows.length === 0 && this.nextPendingAfterId !== null) {
        this.nextPendingAfterId = null
        this.pendingFullBatches = 0
        discoveryRows = await this.readPending(options.batchSize, null)
      }
      const lastId = text(discoveryRows[discoveryRows.length - 1]?.id)
      if (lastId !== '') {
        this.nextPendingAfterId = lastId
        this.pendingFullBatches = discoveryRows.length >= options.batchSize
          ? this.pendingFullBatches + 1
          : 0
      }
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
        dispatched = await this.dispatchEach(events, retryCacheSize)
      } catch (error) {
        firstError ??= { error }
      }
    }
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

  /** 重试通道按编号读取；这些行即使已被其他实例标完成，也由参数化 SQL 一并读出。 */
  private async readByIds(ids: readonly string[]): Promise<Record<string, unknown>[]> {
    const filters: FieldFilter[] = [{ kind: 'oneOf', property: 'id', value: [...ids] }]
    return await this.db.queries<Record<string, unknown>>(OBSERVED_EVENT, OBSERVED_EVENT_PROPERTIES).range({
      filters,
      orders: [{ property: 'id', direction: 'asc' }],
      limit: ids.length,
    })
  }

  /**
   * 读一批尚未派发的事件。
   *
   * `rule_dispatched_at IS NULL` 是权威条件；`afterId` 只做环形分页，让永久失败
   * 行不会永远占住首屏。`id` 排序跨 PostgreSQL identity 与 SQLite INTEGER 一致。
   * 两项分开交给端口：结构化 filter 由 `queries()` 与 SQL 桩直接解释，`where`
   * 只表达严格大于游标，避免业务包依赖上游 DSL 的谓词组合。
   */
  private async readPending(limit: number, afterId: string | null): Promise<Record<string, unknown>[]> {
    return await this.db.queries<Record<string, unknown>>(OBSERVED_EVENT, OBSERVED_EVENT_PROPERTIES).range({
      filters: [PENDING_EVENT_FILTER],
      ...(afterId === null ? {} : { where: pendingAfterIdPredicate(afterId) }),
      orders: [{ property: 'id', direction: 'asc' }],
      limit,
    })
  }

  /**
   * 逐条派发，确保能按事件编号判断失败与延后。
   *
   * `RuleEventDispatcher.replayObserved()` 已经把正常的事件级异常折叠成 `failed`，
   * 但补扫不能依赖这一层永远不抛：这里仍按单条事件隔离，先处理完整批，再把首个
   * 异常交还调用方。成功后持久标记；失败与延后保留待下一轮。
   */
  private async dispatchEach(
    events: readonly RuleObservedEvent[],
    retryCacheSize: number,
  ): Promise<RuleEventDispatchResult> {
    let scanned = 0
    let executed = 0
    let failed = 0
    let deferred = 0
    let firstError: { readonly error: unknown } | null = null
    for (const event of events) {
      try {
        const result = await this.dispatchEvent(event, retryCacheSize)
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

  /** 单条事件派发、条件标记并同步重试集合；异常交给批处理继续下一条。 */
  private async dispatchEvent(
    event: RuleObservedEvent,
    retryCacheSize: number,
  ): Promise<RuleEventDispatchResult> {
    try {
      const result = await this.dispatcher.replayObserved([event], (error) => {
        this.reportError(error)
      })
      // 与实时派发同口径：完成标记表示事件已按当前规则集合评估完毕，零命中
      // 也是一次完整评估；失败与租约延后才保留到下一轮。否则没有任何规则的
      // 历史事件会永久留在补扫池，且之后发布的规则会意外追溯触发旧事件。
      if (result.failed === 0 && (result.deferred ?? 0) === 0) {
        await markObservedEventDispatched(this.db, event.eventId)
        this.pendingEventIds.delete(event.eventId)
      } else {
        this.rememberPending(event.eventId, retryCacheSize)
      }
      return result
    } catch (error) {
      this.rememberPending(event.eventId, retryCacheSize)
      throw error
    }
  }

  /** 解析并校验热重试缓存上限；未配置时按批次规模给出有界默认值。 */
  private retryCacheSizeOf(options: RuleEventReplayOptions): number {
    const limit = options.retryCacheSize
      ?? Math.max(RETRY_CACHE_MIN_SIZE, options.batchSize * RETRY_CACHE_BATCH_MULTIPLIER)
    if (!Number.isSafeInteger(limit) || limit < options.batchSize) {
      throw new RangeError(`补扫重试缓存上限必须是不小于批次的正整数：${String(limit)}`)
    }
    return limit
  }

  /** 按插入顺序淘汰最老编号；淘汰不写数据库完成标记。 */
  private prunePending(limit: number): void {
    while (this.pendingEventIds.size > limit) {
      const oldest = this.pendingEventIds.values().next().value
      if (oldest === undefined) return
      this.pendingEventIds.delete(oldest)
    }
  }

  /** 记录失败编号并维持容量上界；已在集合中的编号保留原插入顺序。 */
  private rememberPending(eventId: string, limit: number): void {
    if (this.pendingEventIds.has(eventId)) return
    this.prunePending(limit - 1)
    this.pendingEventIds.add(eventId)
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
 * 环形发现游标：`id > afterId`。
 *
 * 取列按模型属性名，拼错时显式失败而不是静默 0 行。`id` 是 bigint，比较绑
 * 十进制文本，避免 19 位编号经过 JS number；未派发条件由结构化 filter 单独表达。
 */
function pendingAfterIdPredicate(afterId: string): QueryPredicateBuilder {
  return (table) => {
    const typed = table as unknown as { readonly id?: { gt?: (bound: unknown) => object } }
    if (typeof typed.id?.gt !== 'function') {
      throw new Error('iot-alert: 模型没有属性 "id"，无法构造补扫环形游标。')
    }
    return typed.id.gt(afterId) as never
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
    ...(row.sourceChannel === null || row.sourceChannel === undefined
      ? {}
      : { sourceChannel: text(row.sourceChannel) }),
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
