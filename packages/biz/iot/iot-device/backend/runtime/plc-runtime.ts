/**
 * 装配运行时的 plc4x-ts 会话层。
 *
 * 一个进程一条 Cordis 上下文、一个 `Plc4x` 服务；现场连接在第一次读/写时才建链
 * （`plc.create()` 只装配，`PlcConnectionImpl` 惰性 connect），连接失败表现为
 * `quality: 'bad'` 的样本，不会把 worker 打挂。
 *
 * 这里不引入 Kotlin、不调用外部进程：`CollectionWorker` / `OperationWorker`
 * 拿到的就是 `PlcConnection.read/write` 本身。
 */
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Plc4x } from '@zjarlin/plc4x-ts'
import type { PlcConnection } from '@zjarlin/plc4x-ts'
import type { PlcHealth, PlcSample, PlcScalar, PlcTag } from '@zjarlin/plc4x-ts/shared'
import type { ConnectionConfiguration } from '../../shared/assembly.ts'
import { connectionOptionsOf } from '@zjarlin/iot-driver-ui/backend/mapping'

export interface PlcRuntimeOptions {
  readonly timeoutMs?: number | undefined
}

interface Managed {
  readonly signature: string
  readonly connection: PlcConnection
}

export class PlcRuntime {
  private readonly ctx = new Context()
  private fiber: Fiber | undefined
  private plc: Plc4x | undefined
  private readonly managed = new Map<string, Managed>()

  private constructor(private readonly options: PlcRuntimeOptions) {}

  static async open(options: PlcRuntimeOptions = {}): Promise<PlcRuntime> {
    const runtime = new PlcRuntime(options)
    const scope = runtime.ctx.isolate('plc')
    runtime.fiber = await scope.plugin(Plc4x, {
      enabled: [],
      timeoutMs: options.timeoutMs ?? 3_000,
    })
    runtime.plc = scope.get('plc')
    if (runtime.plc === undefined) throw new Error('PLC 服务未就绪')
    return runtime
  }

  /** 连接参数变化时先关旧链路，避免改了 IP 还在往老 PLC 写。 */
  async ensure(connection: ConnectionConfiguration, tags: readonly PlcTag[] = []): Promise<PlcConnection> {
    const plc = this.requirePlc()
    const id = connection.id ?? connection.name
    const signature = JSON.stringify([
      connection.driverId,
      connection.protocolCode,
      connection.connectionString,
      connection.timeoutMillis,
    ])
    const current = this.managed.get(id)
    if (current !== undefined && current.signature !== signature) {
      await this.close(id)
    }
    const existing = this.managed.get(id)
    if (existing !== undefined) {
      existing.connection.registerTags(tags)
      return existing.connection
    }
    const options = connectionOptionsOf(connection)
    const session = plc.create({ ...options, tags: [...tags] })
    this.managed.set(id, { signature, connection: session })
    return session
  }

  /**
   * 试连一条**不在**连接池里的 URI（`/iot/driver/test` 的落点）。
   *
   * 直接委托 `plc.probe()`：三档结论、不抛、每次新建传输并在结束时关掉。
   * 之所以必须走**这个** `Plc4x` 实例而不是另起一个：`enabled` 白名单与
   * `timeoutMs` 是进程级配置，另起一份会得出「同一份配置在不同地方结论不同」。
   *
   * 它不登记进 `managed`：试连是一次性动作，把失败会话留在池里会让后续采集
   * 拿到一条半死的连接（早先的实现在这里踩过，`probe()` 的注释登记了同一条判据）。
   */
  async probe(uri: string): Promise<PlcHealth> {
    return await this.requirePlc().probe(uri)
  }

  async read(connection: ConnectionConfiguration, tagId: string): Promise<PlcSample> {
    const session = await this.ensure(connection)
    return await session.read(tagId)
  }

  async write(connection: ConnectionConfiguration, tagId: string, value: PlcScalar | readonly PlcScalar[]): Promise<PlcSample> {
    const session = await this.ensure(connection)
    return await session.write(tagId, value)
  }

  async close(id: string): Promise<void> {
    const plc = this.plc
    this.managed.delete(id)
    if (plc !== undefined) await plc.close(id)
  }

  async dispose(): Promise<void> {
    this.managed.clear()
    await this.fiber?.dispose()
    this.fiber = undefined
    this.plc = undefined
  }

  private requirePlc(): Plc4x {
    if (this.plc === undefined) throw new Error('PLC 运行时已关闭')
    return this.plc
  }
}
