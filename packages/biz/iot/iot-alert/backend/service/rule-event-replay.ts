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
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  namedResultOf,
  type Db,
  type FieldFilter,
  type QueryPredicateBuilder,
} from '@zjarlin/tgm-ext/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { ruleSql, type RuleSql } from '../rule-sql.ts'
import type {
  PendingRuleTelemetryDispatch,
  RuleEventDispatchResult,
  RuleObservedEvent,
  RuleTelemetryEvent,
} from './rule-event-dispatcher.ts'
import { RuleEventDispatcher } from './rule-event-dispatcher.ts'
import { markObservedEventDispatched } from './observed-event-dispatch-state.ts'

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
   * 每个补扫通道的失败重试缓存上限，必须不小于 `batchSize`。
   *
   * 缺省为 `batchSize` 的 8 倍且至少 128。事件与遥测各维护一份集合，因此总量
   * 最多是该值的两倍；两个通道分开口径可避免一类永久失败挤占另一类的重试窗口。
   * 永久失败不能占满进程内存；超出上限时淘汰最早进入缓存的编号，数据库中的
   * 未派发状态与发现通道负责再次恢复。
   */
  readonly retryCacheSize?: number
  /** 单轮最多恢复的遥测派发头数量；缺省与事件批次相同。 */
  readonly telemetryBatchSize?: number
}

export interface RuleEventReplayTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 因另一个实例持有未过期租约而本轮延后的版本数；只在大于 0 时出现。 */
  readonly deferred?: number
  /** 本轮处理的事件数。 */
  readonly replayed: number
  /** 本轮尝试恢复的遥测批次数量；只在大于 0 时出现。 */
  readonly replayedTelemetry?: number
  /** 本轮遥测批次中执行失败的规则版本数；只在大于 0 时出现。 */
  readonly telemetryFailed?: number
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

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const RULE_EVENT_REPLAY_SERVICE: ServiceToken<RuleEventReplayScanner> =
  Symbol.for('zjarlin.iot-alert.rule-event-replay') as ServiceToken<RuleEventReplayScanner>

/** 热重试缓存默认覆盖的批次数；给暂态故障留出多轮重试窗口。 */
const RETRY_CACHE_BATCH_MULTIPLIER = 8

/** 小批次配置下的最低缓存容量，避免每次发现都立即淘汰刚进入的编号。 */
const RETRY_CACHE_MIN_SIZE = 128

@Single(RULE_EVENT_REPLAY_SERVICE)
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
  /** 遥测失败项下一轮从哪个编号之后开始重试，避免固定前缀垄断批次。 */
  private nextTelemetryRetryAfterId: string | null = null
  /** 遥测派发头的环形发现游标；与事件游标分开，避免两类待办互相挤占批次。 */
  private nextTelemetryAfterId: string | null = null
  /** 连续读取满批的遥测派发头次数；达到上限后回绕到最小待办编号。 */
  private telemetryFullBatches = 0
  /** 已发现但未完成的遥测派发头，用于下一轮优先重试。 */
  private readonly pendingTelemetryIds = new Set<string>()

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
    // runTick 在创建 current 后同步登记，随后才进入 await。dispose() 若恰好
    // 在这个窗口调用，一次微任务让步后再读一次，避免把“已启动但尚未登记”的
    // 轮次当成空闲，让调用方提前关库。
    return Promise.resolve().then(async () => {
      await current
      await this.current
    }).catch(() => undefined).finally(() => {
      // 本轮失败已由 runTick 交给 onError；这里只等待工作结束。在途轮次结束前
      // 保留错误回调，轮次结束后再释放引用。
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
   * 生产入口是 `start()`，它会把轮次登记到 `current` 并由 `dispose()` 等待。
   * 直接调用本方法只适合单次诊断或测试，调用方必须自行等待完成；不能把它当成
   * 已经登记的定时任务。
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
    const telemetryBatchSize = options.telemetryBatchSize ?? options.batchSize
    if (!Number.isSafeInteger(telemetryBatchSize) || telemetryBatchSize <= 0) {
      throw new RangeError(`遥测补扫批次必须是正整数：${String(telemetryBatchSize)}`)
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
    let telemetryResult = { attempted: 0, failed: 0 }
    try {
      telemetryResult = await this.replayTelemetry(telemetryBatchSize, retryCacheSize)
    } catch (error) {
      // 两条通道互相隔离：事件通道已完成时仍返回事件结果；但遥测读取失败
      // 必须进入整轮错误，否则调用方会把「没有抛错」误当成所有通道都成功。
      firstError ??= { error }
    }
    if (firstError !== null) throw firstError.error
    return {
      ...dispatched,
      replayed: events.length,
      ...(telemetryResult.attempted > 0 ? { replayedTelemetry: telemetryResult.attempted } : {}),
      ...(telemetryResult.failed > 0 ? { telemetryFailed: telemetryResult.failed } : {}),
    }
  }

  /**
   * 恢复尚未收口的遥测派发头。
   *
   * 只读取未完成且头租约空闲或过期的行。派发器会重新原子 claim 头，因此这里
   * 的读取不是授权，跨实例互斥仍由 `claimTelemetryDispatch` 决定。失败与延后
   * 进入有界热缓存，下一轮优先重试；成功收口后由 `dispatched_at` 永久越过。
   */
  private async replayTelemetry(limit: number, retryCacheSize: number): Promise<{
    readonly attempted: number
    readonly failed: number
  }> {
    const retryIds = this.retryTelemetryIds(limit)
    const rows: Record<string, unknown>[] = []
    for (const id of retryIds) {
      const found = await this.readTelemetryById(id)
      if (found === null) {
        this.pendingTelemetryIds.delete(id)
        continue
      }
      rows.push(found)
    }
    const wrap = this.nextTelemetryAfterId !== null
      && this.telemetryFullBatches >= PENDING_WRAP_AFTER_FULL_BATCHES
    let discovered = await this.readPendingTelemetry(limit, wrap ? null : this.nextTelemetryAfterId)
    if (wrap) {
      this.nextTelemetryAfterId = null
      this.telemetryFullBatches = 0
    }
    if (discovered.length === 0 && this.nextTelemetryAfterId !== null) {
      this.nextTelemetryAfterId = null
      this.telemetryFullBatches = 0
      discovered = await this.readPendingTelemetry(limit, null)
    }
    for (const row of discovered) {
      if (!rows.some((candidate) => sameId(candidate.id, row.id))) rows.push(row)
    }
    const last = discovered[discovered.length - 1]
    if (last === undefined) {
      this.nextTelemetryAfterId = null
      this.telemetryFullBatches = 0
    } else {
      this.nextTelemetryAfterId = text(last.id)
      this.telemetryFullBatches = discovered.length >= limit
        ? this.telemetryFullBatches + 1
        : 0
    }
    let attempted = 0
    let failed = 0
    for (const row of rows) {
      const pending = RuleEventDispatcher.eventOfPending(row)
      if (pending === null) {
        this.pendingTelemetryIds.delete(text(row.id))
        continue
      }
      attempted += 1
      const event: RuleTelemetryEvent = {
        dispatchId: pending.dispatchId,
        nodeId: pending.deviceNodeId,
        deviceId: pending.deviceId,
        tenantId: pending.tenantId,
        identifiers: pending.identifiers,
        ...(pending.samples === undefined ? {} : { samples: pending.samples }),
        atMillis: pending.atMillis,
      }
      try {
        const result = await this.dispatcher.dispatch(event, (error, versionId) => {
          this.reportError(error)
          void versionId
        })
        failed += result.failed
        if (result.failed === 0 && (result.deferred ?? 0) === 0) {
          this.pendingTelemetryIds.delete(pending.dispatchId)
        } else {
          this.rememberTelemetryPending(pending.dispatchId, retryCacheSize)
        }
      } catch (error) {
        failed += 1
        this.rememberTelemetryPending(pending.dispatchId, retryCacheSize)
        this.reportError(error)
      }
    }
    return { attempted, failed }
  }

  /**
   * 从遥测失败集合按十进制编号环形取一批，语义与事件重试通道一致。
   *
   * 失败项数量可以大于单轮批次。固定取排序前缀会让编号靠后的失败派发头永远
   * 得不到重试；游标越过末尾后回绕，保证每个失败项都有公平的下一轮机会。
   */
  private retryTelemetryIds(limit: number): string[] {
    const sorted = [...this.pendingTelemetryIds].sort(compareDecimalIds)
    if (sorted.length === 0) {
      this.nextTelemetryRetryAfterId = null
      return []
    }
    const cursor = this.nextTelemetryRetryAfterId
    let start = 0
    if (cursor !== null) {
      const found = sorted.findIndex((id) => compareDecimalIds(id, cursor) > 0)
      start = found < 0 ? 0 : found
    }
    const selected: string[] = []
    for (let offset = 0; offset < Math.min(limit, sorted.length); offset += 1) {
      selected.push(sorted[(start + offset) % sorted.length]!)
    }
    this.nextTelemetryRetryAfterId = selected[selected.length - 1] ?? null
    return selected
  }

  /** 按编号精确读取一条可接手的派发头；租约未过期的行留给持有者。 */
  private async readTelemetryById(id: string): Promise<Record<string, unknown> | null> {
    if (!/^\d+$/.test(id)) return null
    const sql = this.telemetrySql()
    const b = sql.bindings()
    const idCondition = sql.idEquals('id', id, b)
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      sql.sql(
        `SELECT ${sql.idColumn('id', 'id')}, ${sql.idColumn('device_node_id', 'device_node_id')}, `
        + `${sql.idColumn('device_id', 'device_id')}, ${sql.idColumn('tenant_id', 'tenant_id')}, `
        + `${sql.jsonText('identifiers')} AS identifiers, ${sql.jsonText('samples')} AS samples, `
        + `at_millis FROM iot_rule_telemetry_dispatch `
        + `WHERE ${idCondition} AND dispatched_at IS NULL `
        + `AND (claim_token IS NULL OR lease_until < ${sql.nowExpr()})`,
      ),
      b.bindings,
    ))
    return rows.rows[0] ?? null
  }

  /** 读一批可接手的派发头，按编号稳定分页。 */
  private async readPendingTelemetry(
    limit: number,
    afterId: string | null,
  ): Promise<Record<string, unknown>[]> {
    const sql = this.telemetrySql()
    const b = sql.bindings()
    const cursorCondition = afterId === null
      ? ''
      : ` AND ${sql.idGreaterThan('d.id', afterId, b)}`
    const limitSlot = b.add(limit)
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      sql.sql(
        `SELECT ${sql.idColumn('d.id', 'id')}, ${sql.idColumn('d.device_node_id', 'device_node_id')}, `
        + `${sql.idColumn('d.device_id', 'device_id')}, ${sql.idColumn('d.tenant_id', 'tenant_id')}, `
        + `${sql.jsonText('d.identifiers')} AS identifiers, ${sql.jsonText('d.samples')} AS samples, `
        + `d.at_millis FROM iot_rule_telemetry_dispatch d `
        + `WHERE d.dispatched_at IS NULL AND (d.claim_token IS NULL OR d.lease_until < ${sql.nowExpr()})`
        + `${cursorCondition} ORDER BY d.id ASC LIMIT ${limitSlot}`,
      ),
      b.bindings,
    ))
    return rows.rows
  }

  /** 按现有有界事件重试窗口记录遥测编号；淘汰不影响数据库中的待办状态。 */
  private rememberTelemetryPending(dispatchId: string, limit: number): void {
    if (this.pendingTelemetryIds.has(dispatchId)) return
    while (this.pendingTelemetryIds.size >= limit) {
      const oldest = this.pendingTelemetryIds.values().next().value
      if (oldest === undefined) break
      this.pendingTelemetryIds.delete(oldest)
    }
    this.pendingTelemetryIds.add(dispatchId)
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

  /**
   * 重试通道按编号读取，同时重新应用持久完成条件。
   *
   * 本地失败编号可能在两轮之间已被另一个实例成功派发并写入完成标记。只按编号
   * 重读会把该事件再次交给当前规则集合，使之后发布的版本追溯执行历史事件。
   * 完成行不返回、调用方随后的清理逻辑会移除本地重试项；失败与延后行保持 NULL，
   * 下一轮仍继续重试。
   */
  private async readByIds(ids: readonly string[]): Promise<Record<string, unknown>[]> {
    const filters: FieldFilter[] = [
      { kind: 'oneOf', property: 'id', value: [...ids] },
      PENDING_EVENT_FILTER,
    ]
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

  /** 遥测派发头的方言适配；占位符、BIGINT 投影与 JSONB 文本化走同一份规则。 */
  private telemetrySql(): RuleSql {
    return ruleSql(this.db)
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

function sameId(left: unknown, right: unknown): boolean {
  return text(left) === text(right)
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
