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
 * 与轮询任务并行、共用同一 `AbortSignal`；`condition` 型依赖规则引擎，尚未接入，
 * 只记录一条明确的未启动原因，不把它伪装成协议事件。
 *
 * 协议不支持结构化事件（plc4x / MQTT）时不建无意义会话，也不退化成轮询值。
 */
import type {
  AssemblyView,
  ConnectionConfiguration,
  EventBinding,
  PropertySample,
} from '../../shared/assembly.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { pointToPlcTag } from './address-converter.ts'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import type { DeviceEvent } from '@zjarlin/device-client-ts/shared'
import { readingToSample } from './sample-conversion.ts'
import { resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { PlcRuntime } from './plc-runtime.ts'
import { sampleOf } from './sample-conversion.ts'
import { RuntimeTelemetryStore, type ActiveAssembly, type CollectionCheckpoint } from './telemetry-store.ts'

export interface CollectionWorkerOptions {
  readonly tickIntervalMs?: number | undefined
  readonly maxRetries?: number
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

export class CollectionWorker {
  private readonly tasks = new Map<string, RunningTask>()
  private ticking = false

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
      const active = await this.store.active()
      const wanted = new Map(active.map((item) => [item.nodeId, item.revision]))
      const stopped: RunningTask[] = []
      for (const [nodeId, task] of [...this.tasks]) {
        if (wanted.get(nodeId) !== task.revision) {
          task.controller.abort()
          await task.done
          if (this.tasks.get(nodeId)?.controller === task.controller) this.tasks.delete(nodeId)
          stopped.push(task)
        }
      }
      await this.closeUnused(stopped)
      for (const item of active) {
        if (!this.tasks.has(item.nodeId)) this.start(item)
      }
    } finally {
      this.ticking = false
    }
  }

  /** 停止全部任务并关闭连接；worker 退出时调用。 */
  async dispose(): Promise<void> {
    const tasks = [...this.tasks.values()]
    for (const task of tasks) task.controller.abort()
    await Promise.all(tasks.map((task) => task.done))
    this.tasks.clear()
    await this.closeUnused(tasks)
  }

  /**
   * 任务已退出后关掉不再被任何存活任务使用的连接。
   *
   * 订阅型协议（MQTT）的旧主题订阅只能靠重建会话清除；多个任务共用同一连接时
   * 必须跳过，否则改版一台设备会把另一台设备的会话掐掉。关闭异常只记警告，
   * 不能让清理失败卡住 worker 主循环。
   */
  private async closeUnused(stopped: readonly RunningTask[]): Promise<void> {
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
    await Promise.all(
      [...stale].map(async (id) => {
        await this.devices.close(id).catch((error) => {
          console.warn(`[iot-worker] 关闭设备会话 ${id} 失败：${errorMessage(error)}`)
        })
        await this.plc.close(id).catch((error) => {
          console.warn(`[iot-worker] 关闭 PLC 会话 ${id} 失败：${errorMessage(error)}`)
        })
      }),
    )
  }

  private start(active: ActiveAssembly): void {
    const controller = new AbortController()
    const task: RunningTask = { revision: active.revision, controller, done: Promise.resolve(), view: null }
    task.done = this.collect(active, controller.signal, task)
      .catch((error) => {
        console.warn(`[iot-worker] 设备 ${active.deviceId} 采集任务结束：${errorMessage(error)}`)
      })
      .finally(async () => {
        // 先落盘压缩缓冲残留的尾部样本，再移除任务；任务被取消也要走这一步，
        // 否则设备离线前的最后一段历史跟着任务一起丢。
        await this.flushHistory(task)
        if (this.tasks.get(active.nodeId)?.controller === controller) this.tasks.delete(active.nodeId)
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

  private async collect(active: ActiveAssembly, signal: AbortSignal, task: RunningTask): Promise<void> {
    const view = await this.views.view('device', active.deviceId, active.tenantId)
    // 先记下视图：后面任何一步抛错，收尾的 `flushHistory()` 才有视图可用。
    task.view = view
    if (!view.configuration.enabled || view.revision !== active.revision) return
    const checkpoints = await this.store.checkpoints(view.nodeId, view.revision)
    const connections = view.configuration.connections.filter((item) => item.enabled)
    this.warnUnsupportedEvents(view, connections)
    const eventTasks = this.eventTasks(view, connections, signal)
    await Promise.all([
      ...connections.map((connection) => this.pollConnection(view, connection, checkpoints, signal)),
      ...eventTasks,
    ])
  }

  /** 条件触发型事件需要规则引擎，当前只报告未启动，不用轮询值伪造事件。 */
  private warnUnsupportedEvents(
    view: AssemblyView,
    connections: readonly ConnectionConfiguration[],
  ): void {
    for (const event of view.configuration.events) {
      if (event.condition === undefined) continue
      console.warn(`[iot-worker] 事件 ${event.key} 使用条件触发，规则引擎尚未接入，事件绑定未启动`)
    }
    for (const event of view.configuration.events) {
      if (event.subscription === undefined) continue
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
    }
  }

  /** 为每条可用的订阅型事件建立独立任务；条件事件与不支持的协议已在上一步报告。 */
  private eventTasks(
    view: AssemblyView,
    connections: readonly ConnectionConfiguration[],
    signal: AbortSignal,
  ): Promise<void>[] {
    const tasks: Promise<void>[] = []
    for (const event of view.configuration.events) {
      if (event.subscription === undefined) continue
      const connection = connectionOfEvent(connections, event)
      if (connection === undefined || !this.devices.supportsEvents(connection)) continue
      tasks.push(this.pollEventBinding(view, connection, event, signal))
    }
    return tasks
  }

  /**
   * 订阅一条事件绑定，直到任务取消、装配改版或会话断开。
   *
   * 建订失败按指数退避重试；会话断开（例如 OPC UA 服务重启）也走同一条重建路径，
   * 因为监控项绑定在旧会话上，不能继续等一个已经失效的订阅。`appendObservedEvent()`
   * 返回 false 表示 revision / enabled / archived 守卫已拒绝写入，此时直接结束本次
   * 订阅，迟到的回调也不会污染新装配。
   */
  private async pollEventBinding(
    view: AssemblyView,
    connection: ConnectionConfiguration,
    event: EventBinding,
    signal: AbortSignal,
  ): Promise<void> {
    const subscription = event.subscription
    if (subscription === undefined) return
    const connectionName = connection.id ?? connection.name
    // 事件的来源字段取协议码（缺失时退回 driverId），与运行时诊断/协议能力同名。
    const source = connection.protocolCode || connection.driverId
    let failures = 0

    while (!signal.aborted) {
      let cancel: (() => Promise<void>) | undefined
      let stale = false
      try {
        cancel = await this.devices.subscribeEvents(connection, {
          address: subscription.address,
          fields: subscription.fields,
        }, async (deviceEvent) => {
          const accepted = await this.appendEventWithRetry(view, event, source, deviceEvent, signal)
          if (!accepted) stale = true
        })
        failures = 0
        while (!signal.aborted && !stale) {
          if (!this.devices.isConnected(connection)) break
          await delay(EVENT_HEALTH_INTERVAL_MS, signal)
        }
      } catch (error) {
        if (signal.aborted) return
        console.warn(
          `[iot-worker] 订阅事件 ${event.key} 失败（连接 ${connectionName}）：${errorMessage(error)}`,
        )
      } finally {
        await cancel?.().catch(() => undefined)
      }
      if (signal.aborted || stale) return
      failures = Math.min(failures + 1, 8)
      const backoff = Math.min(MAX_BACKOFF_MS, 1_000 * (1 << Math.min(failures, 6)))
      await delay(backoff, signal)
    }
  }

  /**
   * 写一条协议事件，瞬时失败做有限次可中断重试。
   *
   * OPC UA 的事件推送没有客户端确认，数据库一次临时故障就会让这条事件永久消失；
   * 有限重试能吸收连接抖动与短暂死锁，但不能承诺「绝不丢事件」。全部重试仍失败时
   * 记录错误并返回 true，让订阅继续接收后续事件：终止整条订阅只会丢掉更多事件。
   *
   * 返回 false 只表示 revision / enabled / archived 守卫拒绝（`stale`），调用方
   * 应结束旧装配的订阅。
   */
  private async appendEventWithRetry(
    view: AssemblyView,
    event: EventBinding,
    source: string,
    deviceEvent: DeviceEvent,
    signal: AbortSignal,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= EVENT_WRITE_ATTEMPTS; attempt += 1) {
      try {
        return await this.store.appendObservedEvent(view, {
          key: event.key,
          source,
          data: deviceEvent.data,
          ...(deviceEvent.sourceTimeMillis === undefined
            ? {}
            : { sourceTimeMillis: deviceEvent.sourceTimeMillis }),
        })
      } catch (error) {
        if (signal.aborted) return true
        if (attempt >= EVENT_WRITE_ATTEMPTS) {
          console.error(
            `[iot-worker] 事件 ${event.key} 落库失败，已用完 ${EVENT_WRITE_ATTEMPTS} 次尝试：`
            + errorMessage(error),
          )
          return true
        }
        await delay(EVENT_WRITE_RETRY_MS * (2 ** (attempt - 1)), signal)
      }
    }
    return true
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
      await delay(Math.max(0, nextPollAt - Date.now()), signal)
      if (signal.aborted) return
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
          for (const [index, tag] of tags.entries()) {
            const point = points[index]
            if (point === undefined) continue
            samples.push(sampleOf(point, await session.read(tag.id)))
          }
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

/** 任务视图里实际使用的连接 id 集合；视图还没读出时自然为空。 */
function connectionIdsOf(view: AssemblyView | null): readonly string[] {
  if (view === null) return []
  const ids = new Set<string>()
  for (const connection of view.configuration.connections) {
    ids.add(connection.id ?? connection.name)
  }
  return [...ids]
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
