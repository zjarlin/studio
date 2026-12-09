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
 * - 只扫最近 `lookbackMillis` 内的事件，避免一次启动把整张事件表全读回内存；
 * - 游标是 `iot_observed_event.id`，跨重启稳定且单调递增；
 * - 单轮有 `batchSize` 上限，失败的批次下一轮从首条编号继续；
 * - 另一个实例持有未过期租约时记为延后，同样保留首条编号重试，避免租约
 *   持续到时间窗外后事件被游标越过；
 * - 多实例同时扫描是允许的：重放仍走 `RuleEventDispatcher`，真正的去重
 *   在 `iot_rule_event_consume` 的版本级 claim。
 *
 * 这不是「所有已提交事件必然最终被消费」的完整保证：事件行被清理、扫描窗口
 * 配置过短、或规则在事件发生之后才发布，都不会被这里补回来。它只把崩溃窗口
 * 从「必定丢」缩小到「窗口内会被补扫」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import type { RuleEventDispatchResult, RuleObservedEvent } from './rule-event-dispatcher.ts'
import { RuleEventDispatcher } from './rule-event-dispatcher.ts'
import type { QueryPredicateBuilder } from '@zjarlin/grm-db/backend'

/** 与采集侧同一张事件表；bigint 由 `queries()` 投影成十进制文本。 */
const OBSERVED_EVENT = 'IotObservedEvent'

export interface RuleEventReplayOptions {
  /** 回看时长；只扫描 `received_at >= now - lookback` 的事件。 */
  readonly lookbackMillis: number
  /** 单轮最多读回多少条事件。 */
  readonly batchSize: number
}

export interface RuleEventReplayTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 因另一个实例持有未过期租约而本轮延后的版本数；只在大于 0 时出现。 */
  readonly deferred?: number
  /** 本轮读到的事件数；等于 `batchSize` 说明可能还有积压。 */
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
   * 本实例已经扫过的最后一个事件编号。
   *
   * 启动后第一轮按回看窗口扫描，之后只扫更大的编号：否则每分钟都会把同一批
   * 已 COMPLETED 的事件重新走一遍版本 claim，窗口越大开销越高。游标只活在
   * 进程内，重启后重新按窗口扫描，跨实例去重仍由消费账本负责。
   */
  private lastScannedId: string | null = null
  /**
   * 最近一批未完全成功的事件的首条编号。
   *
   * 失败或 `busy` 延后都不能只保留 `lastScannedId` 后继续按时间窗读取：
   * 消费租约最长十分钟，事件可能在下一轮就滑出回看窗口。重试期间改用
   * `id >= 首条编号` 的闭区间，成功后清空，下一轮恢复 `id > 已扫编号`。
   */
  private retryFromId: string | null = null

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
      this.onError?.(error)
    } finally {
      this.running = false
      if (this.current === current) this.current = undefined
    }
  }

  /**
   * 执行一轮补扫。
   *
   * 事件读取用 `queries()`：判据只有 `>=` 与 `<=`，排序按事件编号升序，
   * 两种方言走同一条端口。`data` 在 PG 是 JSONB、SQLite 是 TEXT，
   * 由 `eventOf()` 统一成对象；编号保持十进制文本，不经过 Number。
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
    const cursor = this.lastScannedId
    const retryFrom = this.retryFromId
    const rows = await this.db.queries<Record<string, unknown>>(OBSERVED_EVENT, [
      'id', 'deviceNodeId', 'tenantId', 'interactionKey', 'source', 'sourceTime', 'receivedAt', 'data',
    ]).range({
      // 首轮按回看窗口；之后只扫比游标更大的编号。两种条件都与 `received_at`
      // 互不替代：窗口负责限制启动恢复的量，游标负责避免周期重复。未完成批次
      // 改按首条编号闭区间重试，避免租约持续到窗口之外后事件被漏掉。
      ...(retryFrom !== null
        ? { where: atLeast('id', retryFrom) }
        : cursor === null
          ? { filters: [{ kind: 'gte' as const, property: 'receivedAt', value: since }] }
          : { where: greaterThan('id', cursor) }),
      orders: [{ property: 'id', direction: 'asc' }],
      limit: options.batchSize,
    })
    const events = rows.map((row) => eventOf(row))
    if (events.length === 0) return { scanned: 0, executed: 0, failed: 0, replayed: 0 }
    // 派发器可能在整批返回前抛出（例如版本查询遇到瞬时数据库错误）。先记下
    // 首条编号，异常持续到回看窗口之外时，下一轮仍能从同一批重新读取；整批
    // 成功后才清空重试起点。
    this.retryFromId = text(rows[0]?.id)
    const dispatched: RuleEventDispatchResult = await this.dispatcher.replayObserved(events, (error) => {
      this.onError?.(error)
    })
    const deferred = dispatched.deferred ?? 0
    // 只有整批都没有失败、也没有外部租约延后才推进游标。单条版本失败与 busy
    // 都在派发器内部折叠成计数，不会抛错；这里必须显式检查，否则事件会被游标
    // 永久跳过。未完成时记住首条编号，下一轮按编号闭区间重扫同一批，已成功
    // 版本由消费账本拦下，失败与延后的版本重新尝试。
    if (dispatched.failed === 0 && deferred === 0) {
      this.lastScannedId = text(rows[rows.length - 1]?.id)
      this.retryFromId = null
    }
    return { ...dispatched, replayed: events.length }
  }
}

/**
 * `id >= value`。
 *
 * 失败或 `busy` 的批次必须包含首条事件本身，不能用严格大于；数值保持十进制
 * 文本绑定，19 位编号不经过 `Number`。
 */
function atLeast(property: string, value: string): QueryPredicateBuilder {
  return (table) => {
    const column = table[property] as { gte?: (bound: unknown) => unknown } | undefined
    if (column === undefined || typeof column.gte !== 'function') {
      throw new Error(`iot-alert: 模型没有属性 "${property}"，无法构造补扫重试下界。`)
    }
    return column.gte(value) as never
  }
}

/**
 * `id > value`。
 *
 * `FieldFilter` 只有闭区间 `gte` / `lte`，游标必须是严格大于，否则每轮都会把
 * 上一次最后一条再扫一遍。取列按模型属性名，拼错时显式失败而不是静默 0 行。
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
