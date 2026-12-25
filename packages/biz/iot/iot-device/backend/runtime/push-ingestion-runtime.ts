import { namedResultOf, SqlDialect } from '@zjarlin/tgm-ext/backend'
/**
 * 推送接入运行时：对齐 `iot_driver_binding` 里的 MQTT 推送连接，常驻消费原始帧
 * （旧 JVM `PushIngestionRuntime`）。
 *
 * ## 与采集 worker 分开的原因
 *
 * 采集 worker 由 `iot_assembly_state.enabled` 驱动，推送接入由绑定表驱动；旧 JVM
 * 也因此给它们两把锁（`iot.assembly.runtime` / `iot.push-ingestion.runtime`），
 * 并在 `IOT_COLLECTION_ENABLED=false` 时仍允许推送接入运行。这里沿用同一分层：
 * 本运行时自己拿 `LeaderLoop`，不和采集共用锁，避免「停采集就把推送接入也停了」。
 *
 * ## 对齐语义
 *
 * - 每秒查询一次期望集合：绑定 + 设备都 `deleted=0`、绑定 `status=1`、
 *   `transport=MQTT`、`endpoint LIKE 'mqtt:%'`、`subscribeTopics` 是数组；
 * - 变更检测用 `configuration` 原文比较（旧实现没有 revision 列）；
 * - 每个绑定的配置与连接串/主题决定一条消费任务；配置变了取消旧任务再起新的；
 * - 坏报文与校验错误只记日志；写库等临时失败按有限次数退避重试，
 *   耗尽后仍只记日志、不中断订阅；
 * - 会话失败按 `min(60s, 1s << failures)` 退避重建，失败次数封顶 6；
 * - 取消时只释放本任务的帧消费者；连接在不再被任何任务使用时才关闭。
 */
import { ClientRuntime, DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import type { DeviceFrame } from '@zjarlin/device-client-ts/shared'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { LeaderLoop, type LeaderTenure } from './leader.ts'
import { PushIngestionService } from './push-ingestion-service.ts'

/** 单实例锁键；与旧 JVM 同名，迁移期只允许一方运行。 */
export const PUSH_INGESTION_LOCK_KEY = 'iot.push-ingestion.runtime'

const DEFAULT_TICK_MILLIS = 1_000
const DEFAULT_RETRY_MILLIS = 1_000
const MAX_FAILURES = 6
const MAX_BACKOFF_MILLIS = 60_000
/** 推送接入的连接超时固定 15 秒（旧 JVM 同值，不读绑定配置）。 */
const CONNECTION_TIMEOUT_MILLIS = 15_000
/** 推送任务停机等待：协议层已经各自有清理上限，这里再兜一层，防止迟到的实现永久挂住。 */
const DISPOSE_SETTLE_MILLIS = 2_000
/** 单帧写库默认最多尝试 3 次（首次 + 2 次重试），只覆盖可恢复的临时故障。 */
const DEFAULT_FRAME_RETRY_ATTEMPTS = 3
const DEFAULT_FRAME_RETRY_DELAY_MILLIS = 100
/** 连接中断、锁竞争、死锁与可重试的事务序列化失败。 */
const TRANSIENT_PERSISTENCE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  '40001',
  '40P01',
  '53300',
  '55P03',
  '57P01',
  '57P02',
  '57P03',
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
  'SQLITE_IOERR',
])
const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true })

/** 一条启用中的推送绑定。 */
export interface PushBinding {
  readonly id: string
  readonly ownerNodeId: string
  readonly connectionString: string
  readonly topics: readonly string[]
  /** 配置原文；任何字段变化都要重建任务。 */
  readonly fingerprint: string
}

/** 运行时需要的连接面：读取绑定表 + 集群锁。 */
export interface PushIngestionDb extends Pick<Db, 'dialect' | 'query' | 'transaction' | 'tryLock' | 'client'> {}

export interface PushIngestionRuntimeOptions {
  readonly tickIntervalMs?: number | undefined
  readonly retryIntervalMillis?: number | undefined
  /** 单帧临时写库失败的最大尝试次数（含首次），至少为 1。 */
  readonly frameRetryAttempts?: number | undefined
  /** 帧重试的线性退避基数，测试可注入 0 避免真实等待。 */
  readonly frameRetryDelayMillis?: number | undefined
  /** 会话重建退避的 1 秒基准；测试可注入毫秒级值。 */
  readonly backoffBaseMillis?: number | undefined
  readonly logger?: Pick<Console, 'info' | 'warn' | 'error'>
  /** 采集 worker 的共享运行时；与采集共用连接。测试可直接传一张会话表 `devices`。 */
  readonly runtime?: ClientRuntime
  /** 仅测试夹具：直接给会话表替代 `runtime`。 */
  readonly devices?: DeviceClientRuntime
}

interface RunningTask {
  readonly fingerprint: string
  readonly controller: AbortController
  /** 先建对象再赋 `done`：`consume()` 要用 `task` 之外的字段，`.finally()` 又要回写。 */
  done: Promise<void>
  readonly connectionId: string
}

export interface PushIngestionHandle {
  readonly role: 'leader' | 'standby'
  dispose(): Promise<void>
}

/**
 * 启动推送接入。返回的 `role` 只表示**启动时**是否拿到锁，与采集 worker 同语义。
 *
 * 独立实例（测试）可以直接 `new PushIngestionRuntime(...)` 后调 `tick()`，
 * 不经过 `LeaderLoop`：本类把「对齐一轮」与「持锁常驻」分开，正是为了能测前者。
 */
export class PushIngestionRuntime {
  private readonly tasks = new Map<string, RunningTask>()
  /** 启动过的连接 id；任务停下后仍留一轮，供 `closeUnused()` 关闭。 */
  private readonly knownConnections = new Set<string>()
  private readonly runtime: ClientRuntime
  /** 自己造的会话表才归自己关；共享/注入的 `runtime` 生命周期归调用方。 */
  private readonly ownsRuntime: boolean
  private readonly ingestion: PushIngestionService
  private ticking = false

  constructor(
    private readonly db: PushIngestionDb,
    private readonly options: PushIngestionRuntimeOptions = {},
  ) {
    // 测试夹具可以直接给一张会话表（`devices`）；生产由 `startWorker` 传入共享
    // `ClientRuntime`，与采集任务共用同一条连接。两者都没有时建空表（无绑定可用）。
    this.runtime = options.runtime ?? ClientRuntime.fromDevices(options.devices ?? new DeviceClientRuntime([]))
    this.ownsRuntime = options.runtime === undefined
    this.ingestion = new PushIngestionService(db)
  }

  get tickIntervalMs(): number {
    return this.options.tickIntervalMs ?? DEFAULT_TICK_MILLIS
  }

  /** 对齐一轮期望集合；不可重入。 */
  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const wanted = new Map((await this.pushBindings()).map((binding) => [binding.id, binding]))
      // 1) 配置变化或被删/停用的任务先停；与旧实现同序：取消在启动之前。
      for (const [id, task] of [...this.tasks]) {
        if (wanted.get(id)?.fingerprint === task.fingerprint) continue
        await this.stopTask(id, task)
      }
      // 2) 新配置起任务。
      for (const binding of wanted.values()) {
        if (this.tasks.has(binding.id)) continue
        this.start(binding)
      }
      // 3) 关闭不再被任何任务使用的连接。
      await this.closeUnused()
    } finally {
      this.ticking = false
    }
  }

  /** 停止全部任务并关闭会话。 */
  async dispose(): Promise<void> {
    await Promise.all([...this.tasks.entries()].map(([id, task]) => this.stopTask(id, task)))
    this.tasks.clear()
    // 共享的 `runtime` 属于采集 worker：这里停下订阅任务即可，不能把采集会话表
    // 一起关掉（`startWorker` 的停机流程里推送先于采集退出）。
    if (this.ownsRuntime) await this.runtime.devices.dispose()
  }

  /** 读取期望集合；SQL 按方言处理 JSON 字段。 */
  async pushBindings(): Promise<readonly PushBinding[]> {
    const d = new SqlDialect(() => this.db.dialect())
    const jsonText = d.jsonExtractText('b.configuration', 'transport')
    const endpointText = d.jsonExtractText('b.configuration', 'endpoint')
    const topicsArray = `${d.jsonTypeOf('b.configuration', 'subscribeTopics')} = 'array'`
    // `jsonText()` 让 SQLite 的 TEXT 与 PG 的 jsonb 都交出同一份原文；这是变更检测的
    // 唯一依据，不能让驱动按方言给出不同形状（对象 vs 字符串）。
    const configurationExpr = d.jsonText('b.configuration')
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(b.id AS TEXT) AS id, CAST(b.owner_node_id AS TEXT) AS owner_node_id, `
      + `${configurationExpr} AS configuration `
      + `FROM iot_driver_binding b JOIN iot_device d ON d.id = b.owner_node_id `
      + `WHERE b.deleted = ? AND b.status = ? AND d.deleted = ? `
      + `AND ${jsonText} = ? AND ${endpointText} LIKE ? AND ${topicsArray} ORDER BY b.id`,
    ), [0, 1, 0, 'MQTT', 'mqtt:%']))
    const bindings: PushBinding[] = []
    for (const row of rows.rows) {
      const raw = text(row.configuration)
      // 一条绑定配置损坏不能拖垮整个 tick：跳过它并告警，其余绑定照常收敛。
      let configuration: Record<string, unknown>
      try {
        configuration = parseConfiguration(raw)
      } catch (error) {
        this.options.logger?.warn('MQTT 推送绑定配置无效，已跳过', {
          binding: text(row.id),
          error: errorMessage(error),
        })
        continue
      }
      const topics = topicsOf(configuration.subscribeTopics)
      const connectionString = stringOrEmpty(configuration.endpoint)
      if (connectionString === '' || topics.length === 0) continue
      bindings.push({
        id: text(row.id),
        ownerNodeId: text(row.owner_node_id),
        connectionString,
        topics,
        fingerprint: raw,
      })
    }
    return bindings
  }

  private start(binding: PushBinding): void {
    const controller = new AbortController()
    const connectionId = `push:${binding.id}`
    this.knownConnections.add(connectionId)
    const task: RunningTask = {
      fingerprint: binding.fingerprint,
      controller,
      connectionId,
      done: Promise.resolve(),
    }
    task.done = this.consume(binding, connectionId, controller.signal)
      .catch((error) => {
        this.options.logger?.warn('MQTT 推送接入任务结束', { binding: binding.id, error: errorMessage(error) })
      })
      .finally(() => {
        if (this.tasks.get(binding.id)?.controller === controller) this.tasks.delete(binding.id)
      })
    this.tasks.set(binding.id, task)
  }

  private async stopTask(id: string, task: RunningTask): Promise<void> {
    if (this.tasks.get(id) === task) this.tasks.delete(id)
    task.controller.abort()
    await waitAtMost(task.done, DISPOSE_SETTLE_MILLIS)
  }

  /**
   * 单连接消费循环。
   *
   * 会话/订阅失败才退避重建。单帧的坏字节、坏 JSON 与校验错误只记日志；
   * 写库等临时失败做有限次可取消重试，耗尽后仍不中断订阅。帧回调不抛异常
   * （内部 catch），所以 `subscribeFrames()` 返回的取消函数只在任务被取消、
   * 会话断线时生效。
   *
   * `TEXT` 载荷在进入入站服务前按严格 UTF-8 解码。旧 JVM 的 `decodeToString()`
   * 会把非法序列替换成 U+FFFD，失去「这是坏报文」的信号，替换后的字符串只要
   * 仍是合法 JSON 就会被当成正常遥测写成 `OK`。这里让坏字节走帧级失败分支：
   * 记日志、丢当前帧、不覆盖历史与 latest，订阅继续消费后续报文。
   */
  private async consume(binding: PushBinding, connectionId: string, signal: AbortSignal): Promise<void> {
    const connection = {
      id: connectionId,
      name: connectionId,
      driverId: 'mqtt',
      protocolCode: 'mqtt',
      connectionString: binding.connectionString,
      timeoutMillis: CONNECTION_TIMEOUT_MILLIS,
    }
    let failures = 0
    while (!signal.aborted) {
      let cancel: (() => Promise<void>) | undefined
      let receivedFrame = false
      try {
        const subscription = await this.runtime.subscribeFrames(connection, binding.topics, async (frame) => {
          receivedFrame = true
          let payload: string
          try {
            // 非法 UTF-8 是坏报文，重试只会再次失败，因此放在持久化重试边界之外。
            payload = strictUtf8Decoder.decode(frame.payload)
          } catch (error) {
            this.warnFrame(binding, frame, error, 1, 1, false)
            return
          }
          await this.persistFrame(binding, frame, payload, receivedAtMillis(frame), signal)
        }, signal)
        cancel = subscription.cancel
        // 协议侧流结束（断线/会话关闭）或任务被取消时落定；前者需要重建会话，
        // 后者由 `signal.aborted` 直接退出。
        const outcome = await subscription.closed
        if (signal.aborted) return
        if (outcome.failed) {
          // 只有连接实际交付过帧才算一次成功会话。SUBACK 后立即断开时保留失败
          // 计数，连续故障才会按 2s、4s、8s… 增长，而不是永远重置到 2s。
          if (receivedFrame) failures = 0
          throw outcome.error instanceof Error ? outcome.error : new Error(String(outcome.error))
        }
        failures = 0
      } catch (error) {
        if (signal.aborted) return
        await this.runtime.close(connectionId).catch(() => undefined)
        failures = Math.min(failures + 1, MAX_FAILURES)
        this.options.logger?.warn('MQTT 接入订阅中断', {
          binding: binding.id,
          failures,
          error: errorMessage(error),
        })
      } finally {
        await cancel?.().catch(() => undefined)
      }
      if (signal.aborted) return
      await sleep(backoffMillis(failures, this.options.backoffBaseMillis ?? DEFAULT_RETRY_MILLIS), signal)
    }
  }

  /**
   * 把一帧已经解码的载荷写入入站服务。
   *
   * 输入类 400 是确定性校验失败，立即告警并丢掉当前帧；其余错误按
   * `frameRetryAttempts` 做线性退避。每次等待都观察任务信号，停机或改配置时
   * 不再拖到下一次重试。历史表主键与 latest 采样时间守卫使重复执行保持幂等，
   * 首次事务已提交但调用链中途失败的边界不会产生第二条历史行。
   *
   * 这是进程内有限重试，不提供崩溃级持久收件箱；原始报文在最终失败后仍只留日志。
   */
  private async persistFrame(
    binding: PushBinding,
    frame: DeviceFrame,
    payload: string,
    receivedAtMillis: number,
    signal: AbortSignal,
  ): Promise<void> {
    const attempts = integerOption(this.options.frameRetryAttempts, DEFAULT_FRAME_RETRY_ATTEMPTS)
    const delayMillis = millisOption(this.options.frameRetryDelayMillis, DEFAULT_FRAME_RETRY_DELAY_MILLIS)
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (signal.aborted) return
      try {
        await this.ingestion.ingestConnection(
          binding.id,
          frame.channel,
          payload,
          'TEXT',
          // 只用帧级固定时刻作为解码缺省值；原始属性仍原样交给入站服务。
          { ...frame.attributes, receivedAt: String(receivedAtMillis) },
          receivedAtMillis,
          binding.fingerprint,
        )
        return
      } catch (error) {
        if (isPlatformError(error) && error.status === 400) {
          this.warnFrame(binding, frame, error, attempt, attempts, false)
          return
        }
        if (!isTransientPersistenceError(error) || attempt >= attempts) {
          this.warnFrame(binding, frame, error, attempt, attempts, isTransientPersistenceError(error))
          return
        }
        if (delayMillis > 0) await sleep(delayMillis * attempt, signal)
      }
    }
  }

  /** 帧级告警统一带尝试次数与重试判定，便于从日志区分坏报文与写库持续失败。 */
  private warnFrame(
    binding: PushBinding,
    frame: DeviceFrame,
    error: unknown,
    attempt: number,
    maxAttempts: number,
    retryable: boolean,
  ): void {
    this.options.logger?.warn('MQTT 报文处理失败', {
      binding: binding.id,
      channel: frame.channel,
      attempt,
      maxAttempts,
      retryable,
      error: errorMessage(error),
    })
  }

  /**
   * 关闭本轮已停下、且不再被任何任务占用的连接。
   *
   * 会话 id 与绑定 id 一一对应（`push:<bindingId>`）；已停任务在 `stopTask()` 里
   * 从 `tasks` 删除，所以这里只需对「上一轮见过、这一轮不再出现」的 id 关闭会话。
   * 直接遍历 `tasks` 永远没有 stale 项，等于什么也不做 —— 泄漏的会话会一直连着
   * 旧 broker，配置迁移后仍在往旧连接订阅。
   */
  private async closeUnused(): Promise<void> {
    const inUse = new Set([...this.tasks.values()].map((task) => task.connectionId))
    for (const id of [...this.knownConnections]) {
      if (inUse.has(id)) continue
      try {
        await this.runtime.close(id)
      } catch {
        // 关闭瞬时失败时保留 knownConnections，下一轮 tick 继续尝试；先删记录
        // 会让这条旧 broker 会话永远失去本地句柄。
        continue
      }
      this.knownConnections.delete(id)
    }
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  private sql(statement: string): string {
    return statement
  }
}

/**
 * `subscribeFrames()` 的取消函数只在任务结束/断线后才需要等待；它返回后消费循环
 * 已经退出，所以这里用 `AbortSignal` 和「取消函数」二选一等待。
 *
 * 目前 `ClientRuntime.subscribeFrames()` 的取消函数是幂等的，重复调用安全。
 */
function backoffMillis(failures: number, baseMillis: number): number {
  // 与旧实现同式：base << failures，封顶 60s；失败 0 次（正常结束）也至少等 base。
  const shift = Math.min(failures, 6)
  return Math.min(MAX_BACKOFF_MILLIS, Math.max(0, Math.floor(baseMillis)) * 2 ** shift)
}

/**
 * 优先采用协议给出的接收时间；缺失或非法时使用当前时刻。
 *
 * 这个值在整帧的多次重放间固定，避免无设备时间报文在每次重试时得到新的
 * `sampled_at`。它只用于解码器的兜底时间，不改变 `received_at` 的数据库时间。
 */
function receivedAtMillis(frame: DeviceFrame): number {
  const receivedAt = frame.attributes.receivedAt
  if (receivedAt === undefined || !/^\d+$/.test(receivedAt)) return Date.now()
  const millis = Number(receivedAt)
  return Number.isSafeInteger(millis) ? millis : Date.now()
}

function integerOption(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.floor(value))
}

function millisOption(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

/**
 * 判断写库失败是否值得重试。
 *
 * 只认连接、锁与事务可恢复故障。输入校验、唯一冲突、程序缺陷都不重试：它们
 * 重放多次仍是同一结果，反而会延迟日志与后续帧处理。事务边界可能把驱动错误
 * 包成 `DatabaseUnavailableError`，也可能保留原始 `code`；三处都检查。
 */
function isTransientPersistenceError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as {
    readonly name?: unknown
    readonly code?: unknown
    readonly message?: unknown
    readonly cause?: { readonly code?: unknown } | null | undefined
    readonly driverError?: { readonly code?: unknown } | null | undefined
  }
  if (candidate.name === 'DatabaseUnavailableError') return true
  const codes = [candidate.code, candidate.cause?.code, candidate.driverError?.code]
    .filter((code): code is string | number => typeof code === 'string' || typeof code === 'number')
    .map(String)
  if (codes.some((code) => TRANSIENT_PERSISTENCE_CODES.has(code) || code.startsWith('08'))) return true
  const message = typeof candidate.message === 'string' ? candidate.message : ''
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect/i.test(message)
}

function sleep(millis: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, millis)
    const onAbort = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve()
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function parseConfiguration(raw: string): Record<string, unknown> {
  if (raw.trim() === '') throw new Error('推送绑定配置为空')
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('推送绑定配置不是 JSON 对象')
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    // 单条绑定配置损坏不能拖垮整个 tick：旧实现也只会让这一行解码失败。
    throw new Error(`推送绑定配置不是有效 JSON：${errorMessage(error)}`)
  }
}

function topicsOf(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 持锁常驻：每秒 tick 一次，直到 `stop()`。
 *
 * 与采集 worker 同用 `LeaderLoop`：锁在整段运行期一直握着，进程死亡后另一个
 * 实例下一次尝试即可接班；没拿到锁也继续重试。
 */
export async function startPushIngestion(
  db: PushIngestionDb,
  options: PushIngestionRuntimeOptions = {},
): Promise<PushIngestionHandle> {
  if (options.runtime !== undefined && options.devices !== undefined) {
    throw new Error('PushIngestionRuntimeOptions 不能同时给 runtime 与 devices')
  }
  const runtime = new PushIngestionRuntime(db, options)
  const logger = options.logger ?? console
  const loop = new LeaderLoop<number>(db, PUSH_INGESTION_LOCK_KEY, {
    setup: async () => 0,
    run: async (_state, tenure) => {
      logger.info('MQTT 推送接入已当选', { database: db.dialect(), tickMillis: runtime.tickIntervalMs })
      await runTenure(runtime, tenure, logger)
    },
    retryIntervalMillis: options.retryIntervalMillis ?? DEFAULT_RETRY_MILLIS,
    onError: (error) => logger.error('MQTT 推送接入任期异常，稍后重试', { error: errorMessage(error) }),
  })
  loop.start()
  const first = await loop.first
  let disposal: Promise<void> | undefined
  return {
    role: first === null ? 'standby' : 'leader',
    dispose() {
      disposal ??= (async () => {
        await loop.stop()
        await runtime.dispose()
      })()
      return disposal
    },
  }
}

async function runTenure(
  runtime: PushIngestionRuntime,
  tenure: LeaderTenure,
  logger: Pick<Console, 'info' | 'warn' | 'error'>,
): Promise<void> {
  while (!tenure.stopped) {
    try {
      await runtime.tick()
    } catch (error) {
      // 单轮对齐失败（例如绑定表正被迁移）不退出任期：退出会让锁释放、另一个
      // 实例接手同样失败的数据，表现为两个进程反复抢锁却都起不来。
      logger.error('MQTT 推送接入本轮对齐失败', { error: errorMessage(error) })
    }
    await tenure.sleep(runtime.tickIntervalMs)
  }
}

/** 有界等待；超时只释放停机调用方，任务自身仍在后台收尾。 */
async function waitAtMost(pending: Promise<unknown>, millis: number): Promise<void> {
  if (!Number.isFinite(millis) || millis <= 0) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, millis)
    if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
  })
  await Promise.race([pending.then(() => undefined, () => undefined), timeout])
  if (timer !== undefined) clearTimeout(timer)
}
