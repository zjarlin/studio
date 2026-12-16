/**
 * 纯 TS 采集 worker：对应 Kotlin `AssemblyRuntime`。
 *
 * 每轮 tick 对齐 `iot_assembly_state.enabled` 的设备：装配改版/停用时取消旧任务，
 * 任务内按现场连接轮询绑定点位，按 plc4x-ts 的样本质量标注质量码，再交给
 * `RuntimeTelemetryStore.append()` 做 revision 守卫与落库。
 *
 * 历史数据按点位 `historyPrecision` 做线性拟合压缩（见 `telemetry-store.ts`），
 * 因此任务结束时必须**提交缓冲里残留的尾部点**，否则最后一段历史随任务一起丢 ——
 * 而设备离线/改版前的最后一段正是排查故障最想看的那段。
 *
 * 事件绑定分两类处理：`subscription` 型走协议原生事件通道（当前 OPC UA），
 * `condition` 型在采集侧按事件周期读取一个点位，随后用 `false → true` 的上升沿
 * 产生事件。两者与轮询任务并行、共用同一 `AbortSignal`，最终都写
 * `iot_observed_event`。
 *
 * 协议不支持结构化事件（当前仅 `plc4x-ts`）时不建无意义会话，也不退化成轮询值；
 * MQTT 已声明 `supportsEvents: true`，走同一条事件订阅路径。
 */
import type {
  AssemblyView,
  ConnectionConfiguration,
  EventBinding,
  PropertySample,
} from '../../shared/assembly.ts'
import { randomUUID } from 'node:crypto'
import { eventConditionOf, eventSubscriptionOf } from '../../shared/event-binding.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import {
  isDeviceEventConfigurationError,
  type DeviceEventSubscriptionHandle,
} from '@zjarlin/device-client-ts/shared/contract'
import { readingToSample } from './sample-conversion.ts'
import { PlcRuntime } from './plc-runtime.ts'
import { sampleOf } from './sample-conversion.ts'
// PLC 轮询分支要用这两个符号；漏掉时 Bun 不做类型检查，直到运行时才抛
// ReferenceError: resolvePlcDriver is not defined，把整台设备的采集任务打断。
import { resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { pointToPlcTag } from './address-converter.ts'
import { RuntimeTelemetryStore, type ActiveAssembly, type CollectionCheckpoint } from './telemetry-store.ts'
import { ConditionEventLatchImpl, conditionMatches } from './condition-events.ts'
import { eventDataSchemasOf } from '../service/assembly-plan.ts'
import { EventSchemaError, validateEventData } from './event-schema.ts'
import { ComputedPointService } from '../service/computed-point-service.ts'

export interface CollectionWorkerOptions {
  readonly tickIntervalMs?: number | undefined
  readonly maxRetries?: number
  /** 单条事件绑定允许排队的落库任务上限；超限结束该绑定并重建，防止慢库撑爆内存。 */
  readonly eventQueueLimit?: number
  /**
   * 计算点位求值端口。
   *
   * 缺席时整段计算点逻辑不启动——测试夹具与「只跑采集」的调用方不必构造它，
   * 行为与实现计算点之前逐字一致。
   */
  readonly computed?: ComputedPointService | undefined
  /** 可注入的等待实现，供运行时测试用可控时钟验证退避。 */
  readonly delay?: (millis: number, signal: AbortSignal) => Promise<void>
}

interface RunningTask {
  readonly revision: string
  readonly controller: AbortController
  /**
   * 任务完成信号。非 readonly：必须先建出 `task` 对象再启动 `collect()`，
   * 因为 `collect()` 要用 `task` 记视图、`done` 的回调又要用 `task`。
   */
  done: Promise<void>
  /**
   * 任务退出时要用来提交压缩缓冲的视图。`null` 表示视图还没读出来
   * （`collect()` 在 `view()` 之前就被取消），那种情况下缓冲里也不可能有这台设备的点。
   */
  view: AssemblyView | null
}

const DEFAULT_TICK = 1_000
const MAX_BACKOFF_MS = 60_000
const ERROR_RETRY_MS = 5_000
/** 事件订阅的活性检查周期：会话断开后由这里发现并退避重建。 */
const EVENT_HEALTH_INTERVAL_MS = 1_000
/** 单条事件落库遇到瞬时错误时的重试次数；协议不会因客户端写库失败重发事件。 */
const EVENT_WRITE_ATTEMPTS = 3
/** 事件落库重试的基础间隔，按指数退避且可被 AbortSignal 打断。 */
const EVENT_WRITE_RETRY_MS = 100
/**
 * 计算点位的求值周期。
 *
 * 固定 5 秒而**不**跟着连接周期走：一台设备可能有三条不同周期的连接（1 秒的 PLC、
 * 60 秒的 MQTT），计算点的输入往往跨连接。跟着某一条连接算，就会让另一条连接
 * 的值变旧或重复参与积分；而积分本身按真实 Δt 计算，周期短只是多几次空转。
 */
const COMPUTED_INTERVAL_MS = 5_000
/**
 * 没有计算点的设备：把探测周期放长，避免每台设备每 5 秒都白查一次定义表。
 *
 * 之所以仍要周期性探测（而不是「没有就退出这条分支」）：新增计算点不该要求重启
 * worker。15 秒的探测成本远低于一次重启带来的采集空窗。
 */
const COMPUTED_IDLE_INTERVAL_MS = 15_000
/**
 * 同一批计算点说明的重打间隔。
 *
 * 说明本身是**状态**而不是**事件**（源测点离线会一直成立），所以只在内容变化时打一行；
 * 内容一直不变也每 5 分钟补打一次，免得「日志里最后一次出现是三天前」被当成已经恢复。
 */
const COMPUTED_NOTES_REPEAT_MS = 300_000
/**
 * 单条事件绑定的落库队列上限。
 *
 * OPC UA 的 EventEmitter 不会等待异步回调，数据库持续变慢时事件会继续进入
 * worker。没有上限的串行队列会把内存和已接收事件一起拖到进程崩溃。超限时
 * 结束这条订阅、按既有退避重建，故障至少可见且不会无声涨到无界。
 */
const EVENT_QUEUE_LIMIT = 1_000

export class CollectionWorker {
  private readonly tasks = new Map<string, RunningTask>()
  /**
   * 已自行结束、等待下一次 tick 统一关闭连接的任务。
   *
   * 任务失败时 `.finally()` 会把自己从 `tasks` 删除；若同时直接关闭连接，可能
   * 与 tick 正要为该设备启动的新任务竞争。先暂存到退休集合，由下一轮串行清理，
   * 正常停机时 `dispose()` 也把它们纳入快照。
   */
  private readonly retired = new Set<RunningTask>()
  private ticking = false
  /** 停机状态收口失败只告警一次，避免每轮 tick 都刷同一条错误。 */
  private offlineReconcileFailed = false

  constructor(
    private readonly views: AssemblyViewService,
    private readonly store: RuntimeTelemetryStore,
    private readonly plc: PlcRuntime,
    private readonly devices: DeviceClientRuntime,
    private readonly options: CollectionWorkerOptions = {},
  ) {}

  get tickIntervalMs(): number {
    return this.options.tickIntervalMs ?? DEFAULT_TICK
  }

  /** 对齐期望集合；tick 不可重入，避免同一设备被启动两次。 */
  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      // 停机设备的状态收口不能只靠「本轮任务消失」：worker 重启后任务表是空的，
      // 而装配早就停了，那些设备的 ONLINE 会一直挂着。按库里的装配事实反向收口，
      // 运行期停用与重启前存量一起覆盖；失败不影响本轮采集对齐。
      try {
        await this.store.reconcileOffline()
        this.offlineReconcileFailed = false
      } catch (error) {
        if (!this.offlineReconcileFailed) {
          console.warn(`[iot-worker] 停机设备状态收口失败：${errorMessage(error)}`)
          this.offlineReconcileFailed = true
        }
      }
      const active = await this.store.active()
      const wanted = new Map(active.map((item) => [item.nodeId, item.revision]))
      const retired = [...this.retired]
      for (const task of retired) this.retired.delete(task)
      const stopped: RunningTask[] = []
      for (const [nodeId, task] of [...this.tasks]) {
        if (wanted.get(nodeId) !== task.revision) {
          task.controller.abort()
          await task.done
          if (this.tasks.get(nodeId)?.controller === task.controller) this.tasks.delete(nodeId)
          stopped.push(task)
        }
      }
      const closing = [...retired, ...stopped]
      const failed = await this.closeUnused(closing)
      for (const task of closing) {
        if (connectionIdsOf(task.view).some((id) => failed.has(id))) this.retired.add(task)
      }
      for (const item of active) {
        if (!this.tasks.has(item.nodeId)) this.start(item)
      }
    } finally {
      this.ticking = false
    }
  }

  /** 停止全部任务并关闭连接；worker 退出时调用。 */
  async dispose(): Promise<void> {
    // 自行结束的任务已经从活动表退休，但仍持有需要关闭的协议会话；停机快照
    // 必须把两处合并，否则这些会话会活过整个 worker 生命周期。
    const tasks = new Set([...this.tasks.values(), ...this.retired])
    for (const task of tasks) this.retired.delete(task)
    for (const task of tasks) task.controller.abort()
    await Promise.all([...tasks].map((task) => task.done))
    this.tasks.clear()
    const failed = await this.closeUnused([...tasks])
    for (const task of tasks) {
      if (connectionIdsOf(task.view).some((id) => failed.has(id))) this.retired.add(task)
    }
  }

  /**
   * 任务已退出后关掉不再被任何存活任务使用的连接。
   *
   * 订阅型协议（MQTT）的旧主题订阅只能靠重建会话清除；多个任务共用同一连接时
   * 必须跳过，否则改版一台设备会把另一台设备的会话掐掉。关闭异常只记警告，
   * 不能让清理失败卡住 worker 主循环。
   */
  private async closeUnused(stopped: readonly RunningTask[]): Promise<ReadonlySet<string>> {
    const inUse = new Set<string>()
    for (const task of this.tasks.values()) {
      for (const id of connectionIdsOf(task.view)) inUse.add(id)
    }
    const stale = new Set<string>()
    for (const task of stopped) {
      for (const id of connectionIdsOf(task.view)) {
        if (!inUse.has(id)) stale.add(id)
      }
    }
    const failed = new Set<string>()
    await Promise.all(
      [...stale].map(async (id) => {
        try {
          await this.devices.close(id)
        } catch (error) {
          failed.add(id)
          console.warn(`[iot-worker] 关闭设备会话 ${id} 失败：${errorMessage(error)}`)
        }
        try {
          await this.plc.close(id)
        } catch (error) {
          failed.add(id)
          console.warn(`[iot-worker] 关闭 PLC 会话 ${id} 失败：${errorMessage(error)}`)
        }
      }),
    )
    return failed
  }

  private start(active: ActiveAssembly): void {
    const controller = new AbortController()
    const task: RunningTask = { revision: active.revision, controller, done: Promise.resolve(), view: null }
    task.done = this.collect(active, controller, task)
      .catch((error) => {
        console.warn(`[iot-worker] 设备 ${active.deviceId} 采集任务结束：${errorMessage(error)}`)
      })
      .finally(async () => {
        // 先落盘压缩缓冲残留的尾部样本，再移除任务；任务被取消也要走这一步，
        // 否则设备离线前的最后一段历史跟着任务一起丢。
        await this.flushHistory(task)
        if (this.tasks.get(active.nodeId)?.controller === controller) {
          this.tasks.delete(active.nodeId)
          this.retired.add(task)
        }
      })
    this.tasks.set(active.nodeId, task)
  }

  /**
   * 把某任务视图的待定点写进历史表。
   *
   * 失败只记警告：这条路径总在任务收尾（可能正在被取消）时执行，把异常抛出去
   * 会让 `.finally()` 变成未处理的 rejection，而丢掉剩下的清理步骤。
   */
  private async flushHistory(task: RunningTask): Promise<void> {
    const view = task.view
    if (view === null) return
    try {
      const pending = this.store.flushHistory(view)
      if (pending.length === 0) return
      // 复用 `append()` 的写库路径：它会重新做一次 revision 守卫。
      // 改版后的视图守卫会返回 false，那些点本来也不该写进新版本的历史。
      await this.store.appendHistory(view, pending)
    } catch (error) {
      console.warn(`[iot-worker] 提交压缩缓冲失败，设备 ${view.nodeId}：${errorMessage(error)}`)
    }
  }

  private async collect(active: ActiveAssembly, controller: AbortController, task: RunningTask): Promise<void> {
    const signal = controller.signal
    const pendingView = this.views.view('device', active.deviceId, active.tenantId)
    const view = await waitOrAbort(pendingView, signal)
    // 视图查询可能卡在数据库上。停机时不能继续等它返回，也不能用迟到视图启动采集；
    // 但查询本身仍要挂接结果处理，避免稍后成功被丢弃或失败变成未处理拒绝。
    if (view === undefined || signal.aborted) return
    // 先记下视图：后面任何一步抛错，收尾的 `flushHistory()` 才有视图可用。
    task.view = view
    if (!view.configuration.enabled || view.revision !== active.revision) return
    const checkpoints = await this.store.checkpoints(view.nodeId, view.revision)
    const connections = view.configuration.connections.filter((item) => item.enabled)
    // 事件 data schema 来自「组合后的能力清单」，与试读 / TD 导出共用同一份组合规则。
    // 这里不跑 `compileAssemblyPlan()`：它会把「没有模型」的视图判成不可采集，
    // 从而改变旧 worker 的行为。组合冲突时只放弃 schema 校验并告警，轮询继续。
    let eventSchemas: ReadonlyMap<string, string> = new Map()
    try {
      eventSchemas = eventDataSchemasOf(view)
    } catch (error) {
      console.warn(`[iot-worker] 设备 ${active.deviceId} 的事件 data schema 无法组合，已跳过校验：${errorMessage(error)}`)
    }
    this.warnUnsupportedEvents(view, connections)
    const eventTasks = this.eventTasks(view, connections, eventSchemas, signal)
    // 轮询与事件分支共用同一个 AbortSignal，但 `Promise.all` 只会把首个失败抛给
    // 调用方，不会替我们取消其它分支。若这里直接返回，事件订阅仍绑在旧装配上，
    // 任务又已从表里删除，下一轮 tick 就会再起一套；旧订阅还能继续写迟到事件。
    // 因此任一分支失败都先取消整台设备，再等其它分支完成清理，最后抛出原错误。
    const branches = Promise.all([
      ...connections.map((connection) => this.pollConnection(view, connection, checkpoints, signal)),
      ...eventTasks,
      this.pollComputed(view, signal),
    ])
    try {
      await branches
    } catch (error) {
      controller.abort()
      // 等兄弟分支退出，但不能让它们的二次失败覆盖首个真实原因。取消后的分支
      // 正常返回或抛出取消异常都不会改变最终抛给任务收尾的错误。
      await branches.catch(() => undefined)
      throw error
    }
  }

  /** 只报告无法启动的事件；条件事件缺少可读点位或连接时同样明确告警。 */
  private warnUnsupportedEvents(
    view: AssemblyView,
    connections: readonly ConnectionConfiguration[],
  ): void {
    for (const event of view.configuration.events) {
      const subscription = eventSubscriptionOf(event)
      if (subscription !== undefined) {
        // 历史数据里可能存着空地址（写侧校验是后加的）。这类绑定在协议层必然失败，
        // 直接跳过并告警，避免 worker 用指数退避无限重建一条永远建不起来的订阅。
        if (subscription.address.trim() === '') {
          console.warn(`[iot-worker] 事件 ${event.key} 的原生订阅地址为空，事件绑定未启动`)
          continue
        }
        const connection = connectionOfEvent(connections, event)
        if (connection === undefined) {
          console.warn(`[iot-worker] 事件 ${event.key} 的连接不存在或已停用，事件绑定未启动`)
          continue
        }
        if (this.devices.supportsEvents(connection)) continue
        console.warn(
          `[iot-worker] 协议 ${connection.driverId || connection.protocolCode} 不支持原生事件，`
          + `事件 ${event.key} 未启动`,
        )
        continue
      }
      const condition = eventConditionOf(event)
      if (condition === undefined) {
        console.warn(`[iot-worker] 事件 ${event.key} 既没有原生订阅也没有触发条件，事件绑定未启动`)
        continue
      }
      const point = propertyOfCondition(view, event)
      if (point === undefined) {
        console.warn(`[iot-worker] 事件 ${event.key} 的条件属性不存在，事件绑定未启动`)
        continue
      }
      if (connectionOfProperty(connections, point) === undefined) {
        console.warn(`[iot-worker] 事件 ${event.key} 的条件属性连接不存在或已停用，事件绑定未启动`)
      }
    }
  }

  /**
   * 为每条事件建立任务：订阅型按「连接 + 事件源 + 字段 + 类型」合并，条件型按周期读点位。
   *
   * 同一台设备常把同一 OPC UA 事件源拆成多个语义事件（例如报警与维修通知）。
   * 每条绑定各建一个 EventNotifier 监控项时，协议层会向服务端申请多个发布队列，
   * 事件密集时先打满服务端默认队列，再让客户端内存增长。这里只合并身份完全相同的
   * 声明，字段集合、顺序或事件类型不同仍分别订阅，避免改变回调数据形状与筛选范围。
   */
  private eventTasks(
    view: AssemblyView,
    connections: readonly ConnectionConfiguration[],
    eventSchemas: ReadonlyMap<string, string>,
    signal: AbortSignal,
  ): Promise<void>[] {
    const tasks: Promise<void>[] = []
    const subscriptions = new Map<string, { connection: ConnectionConfiguration; events: EventBinding[] }>()
    for (const event of view.configuration.events) {
      const subscription = eventSubscriptionOf(event)
      if (subscription !== undefined) {
        // 与 `warnUnsupportedEvents()` 同一条判据：空地址不建订阅，避免无效重连。
        if (subscription.address.trim() === '') continue
        const connection = connectionOfEvent(connections, event)
        if (connection === undefined || !this.devices.supportsEvents(connection)) continue
        const identity = subscriptionIdentity(connection, event)
        const existing = subscriptions.get(identity)
        if (existing === undefined) subscriptions.set(identity, { connection, events: [event] })
        else existing.events.push(event)
        continue
      }
      if (eventConditionOf(event) === undefined) continue
      const point = propertyOfCondition(view, event)
      if (point === undefined) continue
      const connection = connectionOfProperty(connections, point)
      if (connection === undefined) continue
      tasks.push(this.pollConditionEvent(view, connection, point, event, eventSchemas.get(event.key), signal))
    }
    for (const group of subscriptions.values()) {
      tasks.push(this.pollEventSubscription(view, group.connection, group.events, eventSchemas, signal))
    }
    return tasks
  }

  /**
   * 条件事件按自己的周期读取一个点位，只在上升沿写事件。
   *
   * 读数与轮询采集共用 {@link readPoints()}，因此工程换算、质量码和协议分支不会
   * 出现第二套口径。质量不是 `OK` 时把边沿状态重置为未知；首次满足只建立基准。
   * 读取或比较失败按指数退避重试，连续失败只记录一次告警，恢复后重新允许告警。
   */
  private async pollConditionEvent(
    view: AssemblyView,
    connection: ConnectionConfiguration,
    point: AssemblyView['configuration']['properties'][number],
    event: EventBinding,
    eventSchema: string | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    const condition = eventConditionOf(event)
    if (condition === undefined) return
    const latch = new ConditionEventLatchImpl()
    let failures = 0
    let failureReported = false
    let nextReadAt = Date.now()

    while (!signal.aborted) {
      await this.wait(Math.max(0, nextReadAt - Date.now()), signal)
      if (signal.aborted) return
      try {
        const pendingRead = this.readPoints(connection, [point])
        const read = await waitOrAbort(pendingRead, signal)
        if (read === undefined || signal.aborted) return
        const sample = read.samples[0]
        // 读取失败时 `readPoints()` 已经给出失败样本；不能先比较再检查错误，
        // 否则混入的旧值可能让边沿状态提前翻转，恢复后凭一次满足误触发。
        if (read.connectionError !== undefined) {
          latch.observe(null)
          failures = Math.min(failures + 1, 8)
          if (!failureReported) {
            console.warn(
              `[iot-worker] 条件事件 ${event.key} 读取失败（连接 ${connection.id ?? connection.name}）：`
              + read.connectionError,
            )
            failureReported = true
          }
          nextReadAt = Date.now() + this.conditionBackoff(event.intervalMillis, failures)
          continue
        }
        let matches: boolean | null = null
        if (sample?.quality === 'OK') {
          try {
            matches = conditionMatches(condition, sample.value)
          } catch (error) {
            // 条件本身不合法（例如对文本做大小比较）不会随重试自行恢复；
            // 停止这条绑定，等配置改版后由新任务重新校验，避免永久空转。
            console.warn(
              `[iot-worker] 条件事件 ${event.key} 的比较条件不合法，事件绑定未启动：`
              + errorMessage(error),
            )
            return
          }
        }
        const triggered = latch.observe(matches)
        failures = 0
        failureReported = false
        nextReadAt = Date.now() + Math.max(1, event.intervalMillis)
        if (triggered && sample !== undefined) {
          const accepted = await this.appendValidatedEvent(
            view,
            event,
            eventSchema,
            'POLLING',
            sample.value,
            sample.sourceTimeMillis,
            undefined,
            signal,
          )
          if (!accepted) return
        }
      } catch (error) {
        if (signal.aborted) return
        latch.observe(null)
        failures = Math.min(failures + 1, 8)
        if (!failureReported) {
          console.warn(
            `[iot-worker] 条件事件 ${event.key} 读取失败（连接 ${connection.id ?? connection.name}）：`
            + errorMessage(error),
          )
          failureReported = true
        }
        nextReadAt = Date.now() + this.conditionBackoff(event.intervalMillis, failures)
      }
    }
  }

  /** 本采集器的可中断等待；默认走真实计时器，测试可以替换它。 */
  private async wait(millis: number, signal: AbortSignal): Promise<void> {
    await (this.options.delay ?? delay)(millis, signal)
  }

  /** 条件读取失败后的退避：指数部分最长一分钟，整体不小于一个观察周期。 */
  private conditionBackoff(intervalMillis: number, failures: number): number {
    return Math.max(
      Math.max(1, intervalMillis),
      Math.min(MAX_BACKOFF_MS, 1_000 * (1 << Math.min(failures, 6))),
    )
  }

  /**
   * 订阅一组身份相同的事件绑定，直到任务取消、装配改版或会话断开。
   *
   * 组内每个绑定仍有自己的物模型 schema 与串行落库队列。schema 失败只丢弃当前
   * 绑定的这一条；队列超限或 revision 守卫拒绝是整组的背压/失效信号，结束当前
   * 共享订阅，但所有已接住的写入先按绑定顺序提交，再由外层决定重建或退出。
   *
   * 建订失败按指数退避重试；会话断开（例如 OPC UA 服务重启）也走同一条重建路径，
   * 因为监控项绑定在旧会话上，不能继续等一个已经失效的订阅。`appendObservedEvent()`
   * 返回 false 表示 revision / enabled / archived 守卫已拒绝写入，整组旧装配订阅
   * 随即退出；已经接住的其它绑定写入仍会提交完，不会被中途截断。
   */
  private async pollEventSubscription(
    view: AssemblyView,
    connection: ConnectionConfiguration,
    events: readonly EventBinding[],
    eventSchemas: ReadonlyMap<string, string>,
    signal: AbortSignal,
  ): Promise<void> {
    const first = events[0]
    const subscription = first === undefined ? undefined : eventSubscriptionOf(first)
    if (first === undefined || subscription === undefined) return
    const connectionName = connection.id ?? connection.name
    const eventKeys = events.map((event) => event.key).join('、')
    // 事件的来源字段取协议码（缺失时退回 driverId），与运行时诊断/协议能力同名。
    const source = connection.protocolCode || connection.driverId
    const queueLimit = this.options.eventQueueLimit ?? EVENT_QUEUE_LIMIT
    if (!Number.isSafeInteger(queueLimit) || queueLimit <= 0) {
      throw new RangeError(`事件队列上限必须是正整数：${String(queueLimit)}`)
    }
    /**
     * 组内每个绑定的独立状态。
     *
     * `writing` 逐条登记已经进入数据库的写入，取消出口要等它们结束；`writeTail`
     * 保证同一绑定的事件按到达顺序提交。共享订阅只负责把同一协议回调复制给每个
     * 绑定，不把它们的队列串成一条，否则一个绑定的排队会阻塞另一个绑定。
     *
     * 队列超限属于整组的背压信号：只丢掉越界的那一条会让该绑定在慢库恢复后
     * 永久停收，只停一个绑定又会让另一绑定继续堆。因此一旦任一队列达到上限，
     * 整组取消当前订阅、等已接住的写入收尾，再按指数退避重建；所有绑定同时恢复。
     */
    const members = events.map((event) => ({
      event,
      eventSchema: eventSchemas.get(event.key),
      writing: new Set<Promise<void>>(),
      writeTail: Promise.resolve(),
      queuedWrites: 0,
    }))
    let failures = 0

    while (!signal.aborted) {
      let handle: DeviceEventSubscriptionHandle | undefined
      let stale = false
      let expired = false
      /**
       * 本轮订阅是否仍可接收回调。
       *
       * 协议取消返回后仍可能把已排队的旧回调交进来；只检查任务级 `signal` 不够，
       * 订阅重建期间信号一直没 abort。离开本轮时先置 false，再取消句柄，确保旧
       * 订阅的迟到事件不会混进下一轮的新订阅。
       */
      let live = true
      // 同一轮订阅内按原因去重，坏帧风暴不会把日志刷满；重建订阅后重新允许告警。
      const reportedDiscards = new Set<string>()
      // 队列超限时主动结束整组订阅的健康等待，不等到下一秒的健康检查。
      let expireNow!: () => void
      const expiredSignal = new Promise<void>((resolve) => { expireNow = resolve })
      try {
        handle = await this.devices.subscribeEvents(connection, {
          address: subscription.address,
          fields: subscription.fields,
          ...(subscription.eventTypes === undefined ? {} : { eventTypes: subscription.eventTypes }),
          onDiscard: (reason) => {
            // 取消后的迟到诊断不再属于当前装配，也不再写日志。
            if (!live || signal.aborted || reportedDiscards.has(reason)) return
            reportedDiscards.add(reason)
            console.warn(
              `[iot-worker] 订阅事件 ${eventKeys} 丢弃协议报文（连接 ${connectionName}）：${reason}`,
            )
          },
        }, (deviceEvent) => {
          // 本轮已经结束或越过背压上限时，旧订阅的回调一律丢弃。
          if (!live || signal.aborted) return undefined
          // 先检查所有绑定的队列，避免同一个协议事件只投给一半绑定。任一队列
          // 达到上限就结束整组订阅，等背压恢复后所有绑定一起重建。
          if (members.some((member) => member.queuedWrites >= queueLimit)) {
            expired = true
            expireNow()
            console.warn(
              `[iot-worker] 事件 ${eventKeys} 的落库队列`
              + `排队超过上限 ${queueLimit}，结束当前订阅并退避重建`,
            )
            return undefined
          }
          const writes: Promise<void>[] = []
          for (const member of members) {
            // 每条绑定各自串行落库。协议层愿意等待时，`Promise.all` 会把慢写
            // 反馈回去；即使协议不等待（OPC UA EventEmitter），每条绑定自己的
            // 队列仍保证顺序与有界并发。
            member.queuedWrites += 1
            let write!: Promise<void>
            write = member.writeTail
              .then(async () => {
                // 任务取消后不再写旧装配；取消出口会等已经接住的写入结束。
                if (signal.aborted) return
                try {
                  const accepted = await this.appendValidatedEvent(
                    view,
                    member.event,
                    member.eventSchema,
                    source,
                    deviceEvent.data,
                    deviceEvent.sourceTimeMillis,
                    deviceEvent.channel,
                    signal,
                  )
                  if (!accepted) stale = true
                } finally {
                  member.queuedWrites -= 1
                }
              })
              .catch((error) => {
                // 回调由协议层异步投递，没有调用方接这个 rejection；吞掉并留下
                // 诊断，不让一条坏事件变成进程级未处理异常。
                console.error(`[iot-worker] 事件 ${member.event.key} 落库回调失败：${errorMessage(error)}`)
              })
              .finally(() => {
                member.writing.delete(write)
              })
            // 登记必须在回调同步阶段完成。若等到队列轮到自己才登记，取消返回瞬间
            // `writing` 可能还是空的，任务收尾会漏掉已经排队但尚未开始的写入。
            member.writing.add(write)
            member.writeTail = write
            writes.push(write)
          }
          return Promise.all(writes).then(() => undefined)
        }, signal)
        failures = 0
        while (!signal.aborted && !stale && !expired) {
          // 订阅句柄是这组绑定的真实生命周期。只看连接级健康有一个竞态：
          // 点位轮询先发现旧会话失效并重建连接后，`isConnected()` 会重新变成
          // true，但本订阅仍绑在已终止的旧监控项上，事件会静默停收。
          const outcome = await Promise.race([
            handle.closed.then(() => 'closed' as const),
            expiredSignal.then(() => 'expired' as const),
            this.wait(EVENT_HEALTH_INTERVAL_MS, signal).then(() => 'tick' as const),
          ])
          if (outcome === 'closed' || outcome === 'expired') expired = true
          else if (!this.devices.isConnected(connection)) break
        }
      } catch (error) {
        if (signal.aborted) return
        const permanent = isDeviceEventConfigurationError(error)
        console.warn(
          `[iot-worker] 订阅事件 ${eventKeys} 失败（连接 ${connectionName}）：${errorMessage(error)}`
          + (permanent ? '；这是永久配置错误，绑定已停止，等待装配改版' : ''),
        )
        // NodeId 不存在、EventNotifier 不可读、过滤子句被拒等错误重试不会自愈。
        // 停掉本组事件任务，保留同设备其它轮询与条件分支继续工作。
        if (permanent) return
      } finally {
        // 先挡旧回调，再取消句柄；顺序反过来会留下一个「取消期间仍接收」的窗口。
        live = false
        await handle?.cancel().catch(() => undefined)
        // 已经开始的写入不受取消中断；等它们结束再让任务收尾，确保 `dispose()`
        // 返回后不会再有旧装配事件落库。取消后的新回调不会再进入写库路径。
        const writing = members.flatMap((member) => [...member.writing])
        if (writing.length > 0) await Promise.all(writing)
      }
      if (signal.aborted || stale) return
      failures = Math.min(failures + 1, 8)
      const backoff = Math.min(MAX_BACKOFF_MS, 1_000 * (1 << Math.min(failures, 6)))
      await this.wait(backoff, signal)
    }
  }

  /**
   * 先按物模型 `data` schema 校验，再写事件。
   *
   * 校验失败只丢弃这一条事件并告警：它是现场数据或模型配置的问题，重试不会让同一份
   * 数据变成合法。订阅与条件边沿都继续工作，避免一条坏事件让整台设备的事件流停摆。
   * 与旧 Kotlin `observeThingEvent()` 的 `outputSchema?.let { validateValue(...) }`
   * 同一判据；schema 缺失时直接放行，所以这里返回的 true/false 仍只表示装配守卫。
   */
  private async appendValidatedEvent(
    view: AssemblyView,
    event: EventBinding,
    eventSchema: string | undefined,
    source: string,
    data: unknown,
    sourceTimeMillis: number | null | undefined,
    sourceChannel: string | undefined,
    signal: AbortSignal,
  ): Promise<boolean> {
    // 协议层建订/取消与回调投递不是同一原子步骤：取消返回后仍可能有一条已排队
    // 的事件进入回调。任务已经停止时不再写库，避免旧装配在停止后才落一条事件。
    if (signal.aborted) return true
    try {
      validateEventData(event.key, eventSchema, data)
    } catch (error) {
      if (error instanceof EventSchemaError) {
        console.warn(`[iot-worker] 事件 ${event.key} 未写入：${error.message}`)
        return true
      }
      throw error
    }
    // 投递键只在 schema 校验通过后生成一次。数据库瞬时失败的三次尝试复用它，
    // 「事务已提交但确认丢失」的重试才会命中同一行；下一条独立协议帧仍生成新键。
    // 不采用远端 EventId 作为键：协议允许合法重放同一 EventId，那应保留为两条现场事件。
    return await this.appendEventWithRetry(
      view,
      event,
      source,
      data,
      sourceTimeMillis,
      sourceChannel,
      randomUUID(),
      signal,
    )
  }

  /**
   * 写一条协议事件，瞬时失败做有限次可中断重试。
   *
   * OPC UA 的事件推送没有客户端确认，数据库一次临时故障就会让这条事件永久消失；
   * 有限重试能吸收连接抖动与短暂死锁，但不能承诺「绝不丢事件」。全部重试仍失败时
   * 记录错误并返回 true，让订阅继续接收后续事件：终止整条订阅只会丢掉更多事件。
   *
   * 返回 false 只表示 revision / enabled / archived 守卫拒绝（`stale`），调用方
   * 应结束旧装配的订阅。成功写入时 `appendObservedEvent()` 已在事务提交后发出
   * 总线事件，这里不重复转发。
   *
   * `deliveryKey` 由 {@link appendValidatedEvent} 为这一次逻辑事件生成，重试之间
   * 保持不变。首次提交成功但确认丢失时，重试会读回同一行并得到同一 `eventId`；
   * 总线仍在这里收到一次已提交事件，因为首次调用没有看到提交结果。
   */
  private async appendEventWithRetry(
    view: AssemblyView,
    event: EventBinding,
    source: string,
    data: unknown,
    sourceTimeMillis: number | null | undefined,
    sourceChannel: string | undefined,
    deliveryKey: string,
    signal: AbortSignal,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= EVENT_WRITE_ATTEMPTS; attempt += 1) {
      // 每次尝试前都检查：等待退避期间任务可能已被取消，不能在取消后补写。
      if (signal.aborted) return true
      try {
        const committed = await this.store.appendObservedEvent(view, {
          key: event.key,
          source,
          data,
          ...(sourceTimeMillis === undefined ? {} : { sourceTimeMillis }),
          ...(sourceChannel === undefined ? {} : { sourceChannel }),
          deliveryKey,
        })
        return committed !== null
      } catch (error) {
        if (signal.aborted) return true
        if (attempt >= EVENT_WRITE_ATTEMPTS) {
          console.error(
            `[iot-worker] 事件 ${event.key} 落库失败，已用完 ${EVENT_WRITE_ATTEMPTS} 次尝试：`
            + errorMessage(error),
          )
          return true
        }
        await this.wait(EVENT_WRITE_RETRY_MS * (2 ** (attempt - 1)), signal)
      }
    }
    return true
  }

  /**
   * 读取一组点位，轮询采集与条件事件共用。
   *
   * 读取失败时为尚未得到样本的点位补上同一条质量码，调用方据此更新采集状态或
   * 重置条件边沿；异常只以 `connectionError` 返回，不让一个连接打挂整个 worker。
   */
  private async readPoints(
    connection: ConnectionConfiguration,
    points: readonly AssemblyView['configuration']['properties'][number][],
  ): Promise<{
    readonly samples: PropertySample[]
    readonly connectionError: string | undefined
  }> {
    const samples: PropertySample[] = []
    let connectionError: string | undefined
    let failureQuality = 'CONNECTION_ERROR'
    try {
      if (this.devices.supports(connection)) {
        // MQTT 这类订阅型协议：会话订阅主题后取最新报文，按装配换算求工程值。
        const addresses = points.map((point) => point.readAddress ?? '')
        const readings = await this.devices.readMany(connection, addresses)
        points.forEach((point, index) => {
          const reading = readings[index]
          if (reading === undefined) return
          // 工程换算与质量码映射都在 `readingToSample()` 里（库那一份口径），
          // 这里不再补一行 `scaled(...)`；早先那样写会让两处口径分叉。
          samples.push(readingToSample(point, reading))
        })
      } else {
        failureQuality = 'PLC_INIT_FAILED'
        const driver = resolvePlcDriver(connection.driverId, connection.protocolCode)
        const tags = points.map((point) => pointToPlcTag(point, driver.protocol, 'read'))
        const session = await this.plc.ensure(connection, tags)
        failureQuality = 'PLC_READ_FAILED'
        // 一次调度整批点位：Modbus/S7 会在会话层合并报文，不再逐点一次往返。
        const readings = await session.readMany(tags.map((tag) => tag.id))
        tags.forEach((tag, index) => {
          const point = points[index]
          const reading = readings[index]
          if (point === undefined || reading === undefined) return
          samples.push(sampleOf(point, reading))
        })
      }
    } catch (error) {
      connectionError = errorMessage(error)
      for (const point of points.slice(samples.length)) {
        samples.push({
          propertyId: point.id ?? point.key,
          key: point.key,
          value: null,
          rawValue: null,
          quality: failureQuality,
          error: connectionError,
        })
      }
    }
    return { samples, connectionError }
  }

  private async pollConnection(
    view: AssemblyView,
    connection: ConnectionConfiguration,
    checkpoints: ReadonlyMap<string, CollectionCheckpoint>,
    signal: AbortSignal,
  ): Promise<void> {
    const points = view.configuration.properties.filter(
      (item) => item.connectionId === connection.id && typeof item.readAddress === 'string' && item.readAddress.trim() !== '',
    )
    if (points.length === 0) return
    const connectionId = connection.id ?? connection.name
    const checkpoint = checkpoints.get(connectionId)
    let nextPollAt = checkpoint?.nextPollAt ?? Date.now()
    let failures = checkpoint?.failures ?? 0

    while (!signal.aborted) {
      await this.wait(Math.max(0, nextPollAt - Date.now()), signal)
      if (signal.aborted) return
      const pendingRead = this.readPoints(connection, points)
      const read = await waitOrAbort(pendingRead, signal)
      if (read === undefined || signal.aborted) return
      const samples = read.samples
      const connectionError = read.connectionError
      const healthy = samples.filter((sample) => sample.quality === 'OK').length
      failures = healthy > 0 ? 0 : Math.min(failures + 1, this.options.maxRetries ?? 20)
      const interval = failures === 0
        ? Math.max(1, connection.intervalMillis)
        : Math.max(connection.intervalMillis, Math.min(MAX_BACKOFF_MS, 1_000 * (1 << Math.min(failures, 6))))
      nextPollAt = Date.now() + (connectionError === undefined ? interval : ERROR_RETRY_MS)
      const accepted = await this.store.append(view, connectionId, samples, nextPollAt, failures, connectionError)
      if (!accepted) return
    }
  }

  /**
   * 计算点位的求值循环（每台设备一条）。
   *
   * 三条设计取舍：
   *
   * - **与连接解耦**：输入来自 `iot_aggregate_latest`（连接刚写进去的就是那些行），
   *   不依赖某一批采样，也不需要跨连接的批合并；
   * - **错误不打断采集**：这里捕获所有异常并打一行告警。计算点配错（表达式坏、
   *   引用不存在的点）是配置问题，不该让整台设备停止上报；
   * - **只在主任期跑**：本循环属于采集任务，任务只在 `LeaderLoop` 当选时启动，
   *   所以积分累加与窗口边界不会在多实例上各算一遍。
   */
  private async pollComputed(view: AssemblyView, signal: AbortSignal): Promise<void> {
    const computed = this.options.computed
    if (computed === undefined) return
    /**
     * 源测点的采集周期（各连接里最大的那个）。过期判据的默认值要按它算：
     * 求值节拍是 5 秒，但源点可能 60 秒才采一次，只按求值节拍判过期会让
     * 正常上报的设备每个周期后半段都刷「已过期」，计算点长期停在 STALE。
     */
    const sourceIntervalMillis = view.configuration.connections
      .reduce((max, connection) => Math.max(max, Number(connection.intervalMillis) || 0), 0)
    let hasDefinitions = false
    let failures = 0
    /** 上一批说明的签名与打印时刻：同一批说明只在变化时打，或每 5 分钟重打一次。 */
    let lastNotes = ''
    let lastNotesAt = 0
    while (!signal.aborted) {
      await this.wait(hasDefinitions ? COMPUTED_INTERVAL_MS : COMPUTED_IDLE_INTERVAL_MS, signal)
      if (signal.aborted) return
      const now = Date.now()
      try {
        const evaluation = await computed.evaluate(view.nodeId, now, COMPUTED_INTERVAL_MS, sourceIntervalMillis)
        failures = 0
        if (evaluation === null) continue
        hasDefinitions = true
        const accepted = await this.store.appendDerived(
          view,
          evaluation.samples,
          evaluation.states,
          evaluation.precisions,
          now,
        )
        if (!accepted) return
        if (evaluation.notes.length > 0) {
          // 每个被跳过的点每轮都会产生一条说明：按设备去重成一行，**且只在说明变化时打**。
          // 源测点离线/过期会一直成立，每 5 秒重打同一行只会把日志刷满；状态变了才值得再看一眼。
          const notes = evaluation.notes.slice(0, 5).join('；')
          if (notes !== lastNotes || now - lastNotesAt >= COMPUTED_NOTES_REPEAT_MS) {
            console.warn(`[iot-worker] 设备 ${view.nodeId} 的计算点：${notes}`)
            lastNotes = notes
            lastNotesAt = now
          }
        } else {
          lastNotes = ''
        }
      } catch (error) {
        failures += 1
        // 连续失败只打一行，退避到 30 秒；成功一轮就清零。
        if (failures === 1 || failures % 12 === 0) {
          console.warn(`[iot-worker] 设备 ${view.nodeId} 的计算点求值失败：${errorMessage(error)}`)
        }
        await this.wait(Math.min(30_000, COMPUTED_INTERVAL_MS * failures), signal)
      }
    }
  }
}

/**
 * 协议订阅的身份：连接、事件源地址、字段列表与事件类型都相同才可共享一条监控。
 *
 * 字段顺序也参与身份：`DeviceEvent.data` 按声明顺序映射，交换字段会让下游按
 * 错误的键读值。不要在这里把字段并集塞给共享订阅；一个绑定只声明 `Message`、
 * 另一个声明 `Severity` 时，合并后的结构会改变两边 schema 的判据。
 */
function subscriptionIdentity(
  connection: ConnectionConfiguration,
  event: EventBinding,
): string {
  const subscription = eventSubscriptionOf(event)
  if (subscription === undefined) return ''
  return JSON.stringify([
    connection.id ?? connection.name,
    subscription.address,
    subscription.fields,
    subscription.eventTypes ?? [],
  ])
}

/** 事件绑定的连接 id 可能写成连接节点 id 或名称，两者都接受。 */
function connectionOfEvent(
  connections: readonly ConnectionConfiguration[],
  event: EventBinding,
): ConnectionConfiguration | undefined {
  if (event.connectionId === undefined) return undefined
  return connections.find(
    (connection) => connection.id === event.connectionId || connection.name === event.connectionId,
  )
}

/** 条件事件引用的点位；键不唯一时与采集侧一致，取配置中的第一条。 */
function propertyOfCondition(
  view: AssemblyView,
  event: EventBinding,
): AssemblyView['configuration']['properties'][number] | undefined {
  const key = eventConditionOf(event)?.propertyKey
  if (key === undefined) return undefined
  return view.configuration.properties.find(
    (point) => point.key === key && typeof point.readAddress === 'string' && point.readAddress.trim() !== '',
  )
}

/** 点位所属的已启用连接；连接 id 或名称都可以写在 `connectionId` 里。 */
function connectionOfProperty(
  connections: readonly ConnectionConfiguration[],
  point: AssemblyView['configuration']['properties'][number],
): ConnectionConfiguration | undefined {
  return connections.find(
    (connection) => connection.id === point.connectionId || connection.name === point.connectionId,
  )
}

/** 任务视图里实际使用的连接 id 集合；视图还没读出时自然为空。 */
function connectionIdsOf(view: AssemblyView | null): readonly string[] {
  if (view === null) return []
  const ids = new Set<string>()
  for (const connection of view.configuration.connections) {
    ids.add(connection.id ?? connection.name)
  }
  return [...ids]
}

/**
 * 等待一个可能阻塞的异步结果，同时在任务取消时立即返回。
 *
 * 只检查 `signal.aborted` 不够：`dispose()` 等待的仍是原 Promise，查询卡住时
 * 仍会拖住停机。这里让取消先落定，并保留原 Promise 的消费逻辑。迟到成功直接
 * 丢弃，迟到失败也在这里消化，防止任务退出后出现未处理拒绝。
 */
async function waitOrAbort<T>(pending: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) {
    pending.catch(() => undefined)
    return undefined
  }
  return await new Promise<T | undefined>((resolve, reject) => {
    const onAbort = (): void => resolve(undefined)
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

/** 可中断等待：取消采集时要立刻醒来，不能等下一次 nextPollAt 到期。 */
function delay(millis: number, signal: AbortSignal): Promise<void> {
  if (millis <= 0) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, millis)
    signal.addEventListener('abort', finish, { once: true })
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
