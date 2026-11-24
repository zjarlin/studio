/**
 * 纯 TS 采集 worker：对应 Kotlin `AssemblyRuntime`。
 *
 * 每轮 tick 对齐 `iot_assembly_state.enabled` 的设备：装配改版/停用时取消旧任务，
 * 任务内按现场连接轮询绑定点位，按 plc4x-ts 的样本质量标注质量码，再交给
 * `RuntimeTelemetryStore.append()` 做 revision 守卫与落库。
 *
 * 与 Kotlin 的已知差异（不伪造能力）：plc4x-ts 没有订阅型事件通道，
 * 所以 `configuration.events` 目前不启动任务；`historyPrecision` 的线性压缩缓冲
 * 也尚未移植，历史表按每次采样写入。
 */
import type { PlcSample } from '@zjarlin/plc4x-ts/shared'
import type { AssemblyView, ConnectionConfiguration, PropertyConfiguration, PropertySample } from '../../shared/index.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { pointToPlcTag } from './address-converter.ts'
import { resolvePlcDriver } from './driver-mapping.ts'
import { PlcRuntime } from './plc-runtime.ts'
import { RuntimeTelemetryStore, type ActiveAssembly, type CollectionCheckpoint } from './telemetry-store.ts'

export interface CollectionWorkerOptions {
  readonly tickIntervalMs?: number
  readonly maxRetries?: number
}

interface RunningTask {
  readonly revision: string
  readonly controller: AbortController
  readonly done: Promise<void>
}

const DEFAULT_TICK = 1_000
const MAX_BACKOFF_MS = 60_000
const ERROR_RETRY_MS = 5_000

export class CollectionWorker {
  private readonly tasks = new Map<string, RunningTask>()
  private ticking = false

  constructor(
    private readonly views: AssemblyViewService,
    private readonly store: RuntimeTelemetryStore,
    private readonly plc: PlcRuntime,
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
      for (const [nodeId, task] of [...this.tasks]) {
        if (wanted.get(nodeId) !== task.revision) {
          task.controller.abort()
          await task.done
        }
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
    for (const task of [...this.tasks.values()]) task.controller.abort()
    await Promise.all([...this.tasks.values()].map((task) => task.done))
    this.tasks.clear()
  }

  private start(active: ActiveAssembly): void {
    const controller = new AbortController()
    const done = this.collect(active, controller.signal)
      .catch((error) => {
        console.warn(`[iot-worker] 设备 ${active.deviceId} 采集任务结束：${errorMessage(error)}`)
      })
      .finally(() => {
        if (this.tasks.get(active.nodeId)?.controller === controller) this.tasks.delete(active.nodeId)
      })
    this.tasks.set(active.nodeId, { revision: active.revision, controller, done })
  }

  private async collect(active: ActiveAssembly, signal: AbortSignal): Promise<void> {
    const view = await this.views.view('device', active.deviceId, active.tenantId)
    if (!view.configuration.enabled || view.revision !== active.revision) return
    const checkpoints = await this.store.checkpoints(view.nodeId, view.revision)
    const connections = view.configuration.connections.filter((item) => item.enabled)
    if (view.configuration.events.length > 0) {
      console.warn('[iot-worker] plc4x-ts 暂无订阅型事件通道，事件绑定未启动')
    }
    await Promise.all(connections.map((connection) => this.pollConnection(view, connection, checkpoints, signal)))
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
      try {
        const driver = resolvePlcDriver(connection.driverId, connection.protocolCode)
        const tags = points.map((point) => pointToPlcTag(point, driver.protocol, 'read'))
        const session = await this.plc.ensure(connection, tags)
        for (const [index, tag] of tags.entries()) {
          const point = points[index]
          if (point === undefined) continue
          samples.push(sampleOf(point, await session.read(tag.id)))
        }
      } catch (error) {
        connectionError = errorMessage(error)
        for (const point of points) {
          samples.push({
            propertyId: point.id ?? point.key,
            key: point.key,
            value: null,
            rawValue: null,
            quality: 'CONNECTION_ERROR',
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

/** plc4x-ts 样本 → 平台 `PropertySample`，按装配的二次换算求工程值。 */
function sampleOf(point: PropertyConfiguration, sample: PlcSample): PropertySample {
  const propertyId = point.id ?? point.key
  if (sample.quality !== 'good') {
    return {
      propertyId,
      key: point.key,
      value: null,
      rawValue: sample.value ?? null,
      quality: sample.error?.code ?? 'BAD',
      error: sample.error?.message,
    }
  }
  const raw = sample.value
  const value = scaled(typeof raw === 'number' ? raw : null, point)
  const sourceTime = sample.sourceTimestamp === undefined ? Number.NaN : Date.parse(sample.sourceTimestamp)
  return {
    propertyId,
    key: point.key,
    value,
    rawValue: raw ?? null,
    quality: 'OK',
    ...(Number.isFinite(sourceTime) ? { sourceTimeMillis: sourceTime } : {}),
  }
}

function scaled(raw: number | null, point: PropertyConfiguration | undefined): unknown {
  if (raw === null || !Number.isFinite(raw) || point === undefined) return raw
  const q = Number(point.quadratic ?? 0)
  const scale = Number(point.scale ?? 1)
  const offset = Number(point.offset ?? 0)
  if (q === 0 && scale === 1 && offset === 0) return raw
  const value = q * raw * raw + scale * raw + offset
  return Number.isFinite(value) ? value : raw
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
