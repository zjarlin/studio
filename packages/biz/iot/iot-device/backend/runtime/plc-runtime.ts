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
import { Plc4x, loadDriverSource } from '@zjarlin/plc4x-ts'
import type { PlcConnection, PlcDriver, PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { PlcHealth, PlcSample, PlcScalar, PlcTag } from '@zjarlin/plc4x-ts/shared'
import { pointToPlcTag } from './address-converter.ts'
import { resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import type { RuntimeDriverShape } from '@zjarlin/iot-driver-ui/backend/mapping'
import type { ConnectionConfiguration, PropertyConfiguration } from '../../shared/assembly.ts'
import type { RuntimeDriverSource as StoredRuntimeDriverSource } from '../../shared/runtime-driver.ts'
import { connectionOptionsOf } from '@zjarlin/iot-driver-ui/backend/mapping'

export interface PlcRuntimeOptions {
  readonly timeoutMs?: number | undefined
  /** 已启用源码驱动的持久化行；缺省表示只有内置驱动。 */
  readonly runtimeDrivers?: readonly RuntimeDriverSource[] | undefined
}

/**
 * 一条已启用源码驱动的装载输入。
 *
 * SQL 与表结构在 `iot-driver` 的持久化端口里；本文件只接受「源码 + 协议 +
 * 版本」这一最小形状，避免 worker 为了加载驱动反向依赖驱动包的 HTTP 面。
 */
export type RuntimeDriverSource = StoredRuntimeDriverSource

interface RegisteredRuntimeDriver {
  readonly driver: PlcDriver
  readonly dispose: () => void
  readonly version: number
  readonly hash: string
}

/** 一条源码驱动的同步结果；worker 用它把「改了什么」写进日志。 */
export interface RuntimeDriverSyncResult {
  readonly added: readonly string[]
  readonly replaced: readonly string[]
  readonly removed: readonly string[]
  readonly failed: readonly { readonly protocol: string; readonly error: string }[]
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
  private readonly runtimeDrivers = new Map<string, RegisteredRuntimeDriver>()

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
    await runtime.loadRuntimeDrivers(options.runtimeDrivers ?? [])
    return runtime
  }

  /**
   * 装载并同步已启用的源码驱动。
   *
   * 加载失败的条目**跳过并留一条告警**：一条坏源码不能把整个采集 worker 打挂，
   * 否则现场所有设备都会停，而界面只看到驱动详情里一条错误。跳过时该协议仍是
   * 「未注册」，使用它的连接会在采集时得到明确的未注册错误。
   *
   * 同时处理三种运行期变化：新增注册、同协议换版（先撤旧注册再注册新的）、
   * 行被禁用或删除（撤注册）。换版与删除前先把该协议的活动连接关掉，否则旧会话
   * 会一直用旧驱动对象，直到设备下次掉线才换过来。
   */
  private async loadRuntimeDrivers(sources: readonly RuntimeDriverSource[]): Promise<RuntimeDriverSyncResult> {
    const plc = this.requirePlc()
    const wanted = new Map(sources.map((item) => [item.protocol, item]))
    const added: string[] = []
    const replaced: string[] = []
    const removed: string[] = []
    const failed: { protocol: string; error: string }[] = []

    for (const protocol of [...this.runtimeDrivers.keys()].sort()) {
      if (wanted.has(protocol)) continue
      await this.unregisterRuntimeDriver(protocol)
      removed.push(protocol)
      plc.onLog('info', `已停用源码驱动 ${protocol}`, {})
    }

    for (const item of [...sources].sort((a, b) => a.protocol.localeCompare(b.protocol))) {
      const existing = this.runtimeDrivers.get(item.protocol)
      if (existing !== undefined && existing.version === item.version && existing.hash === item.hash) continue
      try {
        const { driver, descriptor } = await loadDriverSource(item.source, {
          filename: `runtime-driver-${item.protocol}-v${item.version}.ts`,
        })
        if (descriptor.protocol !== item.protocol) {
          throw new Error(
            `源码声明的协议 ${descriptor.protocol} 与持久化协议 ${item.protocol} 不一致`,
          )
        }
        if (plc.protocols().includes(item.protocol) && existing === undefined) {
          throw new Error(
            `协议 ${item.protocol} 已由内置驱动占用，拒绝静默覆盖`,
          )
        }
        if (existing !== undefined) {
          await this.unregisterRuntimeDriver(item.protocol)
        }
        const dispose = plc.register(driver)
        this.runtimeDrivers.set(item.protocol, {
          driver,
          dispose,
          version: item.version,
          hash: item.hash,
        })
        if (existing === undefined) added.push(item.protocol)
        else replaced.push(item.protocol)
        plc.onLog('info', `已装载源码驱动 ${item.protocol} v${item.version}`, {
          hash: item.hash,
          ...(existing === undefined ? {} : { previousVersion: existing.version }),
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        failed.push({ protocol: item.protocol, error: message })
        plc.onLog('warn', `源码驱动 ${item.protocol} 装载失败，已跳过`, {
          version: item.version,
          hash: item.hash,
          error: message,
        })
      }
    }
    return { added, replaced, removed, failed }
  }

  /**
   * 撤掉一个源码驱动并关闭还在用它的连接。
   *
   * 顺序不能反：先关连接（它们在 finally 里清 session），再撤注册。只撤注册不会
   * 停止正在跑的任务，旧驱动对象仍被 `PlcConnectionImpl` 持有。
   */
  private async unregisterRuntimeDriver(protocol: string): Promise<void> {
    const entry = this.runtimeDrivers.get(protocol)
    if (entry === undefined) return
    this.runtimeDrivers.delete(protocol)
    await this.closeProtocol(protocol, undefined, (message) => {
      this.requirePlc().onLog('warn', message, {})
    })
    entry.dispose()
  }

  /**
   * 运行期同步入口：worker 定时把持久化的启用集合交给它。
   *
   * 刷新失败（数据库暂时不可用、单条源码装载抛错）不改变现有注册表，
   * 调用方只记账并继续采集。这与启动时的容错理由相同。
   */
  async syncRuntimeDrivers(sources: readonly RuntimeDriverSource[]): Promise<RuntimeDriverSyncResult> {
    return await this.loadRuntimeDrivers(sources)
  }

  /** 当前生效的驱动声明（内置 + 已装载源码）。 */
  describeDrivers(): readonly PlcDriverDescriptor[] {
    return this.requirePlc().describeDrivers()
  }

  /** 当前生效协议名（内置 + 源码），用于平台映射与保存期校验。 */
  protocols(): readonly string[] {
    return this.requirePlc().protocols()
  }

  /** 当前生效的驱动本体（按协议名取栈顶），平台地址换算按它分派。 */
  driverOf(protocol: string): PlcDriver | undefined {
    return this.requirePlc().driver(protocol)
  }

  /**
   * 连接串解析需要的驱动声明（内置 + 已装载源码）。
   *
   * 不能只挑 `protocol` / `transportKind` / `defaultPort`：自定义驱动的连接参数
   * 与认证支持是 URI 解析器的判据，少传会让 `?slot=1&password=…` 一类键被当作
   * 未知参数静默收集，运行期驱动收不到它们。
   */
  connectionDescriptors(): readonly RuntimeDriverShape[] {
    return this.describeDrivers().map((driver) => ({
      protocol: driver.protocol,
      transportKind: driver.transportKind,
      ...(driver.defaultPort === undefined ? {} : { defaultPort: driver.defaultPort }),
      defaultDataFormat: driver.defaultDataFormat,
      connectionParameters: driver.connectionParameters,
      supportsAuth: driver.supportsAuth,
    }))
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
    const options = connectionOptionsOf(connection, this.connectionDescriptors())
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

  /**
   * 平台点位 → 驱动的 `PlcTag`。
   *
   * 内置协议的地址语法由库统一换算；运行期源码驱动的语法由作者在
   * `convertAddress()` 里声明。这里按**当前已装载的驱动**分派，三条采集入口
   * 都走它，不能各自再调一次静态换算器。
   */
  tagOf(
    point: Pick<PropertyConfiguration, 'key' | 'readAddress' | 'writeAddress'>,
    connection: ConnectionConfiguration,
    direction: 'read' | 'write',
  ): ReturnType<typeof pointToPlcTag> {
    const protocol = resolvePlcDriver(
      connection.driverId,
      connection.protocolCode,
      undefined,
      this.protocols(),
    ).protocol
    const driver = this.driverOf(protocol)
    if (driver === undefined) throw new Error(`未装载的 PLC 驱动：${protocol}`)
    if (driver.convertAddress === undefined) {
      return pointToPlcTag(point, driver.protocol, direction)
    }
    const address = direction === 'write' ? point.writeAddress : point.readAddress
    if (typeof address !== 'string' || address.trim() === '') {
      throw new Error(`点位 ${point.key} 没有可用的${direction === 'write' ? '写入' : '读取'}地址`)
    }
    const converted = driver.convertAddress(address, direction)
    return {
      id: `${direction}:${point.key}`,
      address: converted.address,
      dataType: converted.dataType,
      length: converted.length,
      ...(converted.dataFormat === undefined ? {} : { dataFormat: converted.dataFormat }),
      access: 'readwrite',
      metadata: { platformAddress: address },
    }
  }

  /** 一批点位一次调度：底层驱动能合并报文时就只发一次（如 Modbus 连续寄存器）。 */
  async readMany(
    connection: ConnectionConfiguration,
    tagIds: readonly string[],
  ): Promise<readonly PlcSample[]> {
    const session = await this.ensure(connection)
    return await session.readMany(tagIds)
  }

  async writeMany(
    connection: ConnectionConfiguration,
    entries: readonly { tagId: string; value: PlcScalar | readonly PlcScalar[] }[],
  ): Promise<readonly PlcSample[]> {
    const session = await this.ensure(connection)
    return await session.writeMany(
      entries.map((entry) => ({ target: entry.tagId, value: entry.value })),
    )
  }

  async close(id: string): Promise<void> {
    const plc = this.plc
    this.managed.delete(id)
    if (plc !== undefined) await plc.close(id)
  }

  /**
   * 关掉使用指定协议的连接。
   *
   * 驱动被禁用或源码换版时，老连接仍持有旧驱动对象；不主动关闭的话，
   * 采集会继续按旧实现工作，直到设备重新建链才生效。`dropMatcher` 省略时关全部
   * 同协议连接，采集 worker 用它清理被禁用/换版的协议；给谓词时只关选中条目，
   * 记录页的删除动作不会误伤同协议的其它连接。关闭失败只记告警，不能让一条
   * 半死链路挡住驱动切换。
   */
  async closeProtocol(
    protocol: string,
    dropMatcher?: (id: string, connection: PlcConnection) => boolean,
    log: (message: string) => void = console.warn,
  ): Promise<number> {
    const ids = [...this.managed.entries()]
      .filter(([id, managed]) =>
        managed.connection.protocol === protocol
        && (dropMatcher === undefined || dropMatcher(id, managed.connection)))
      .map(([id]) => id)
    for (const id of ids) {
      await this.close(id).catch((error: unknown) => {
        log(`关闭协议 ${protocol} 的连接 ${id} 失败：${error instanceof Error ? error.message : String(error)}`)
      })
    }
    return ids.length
  }

  async dispose(): Promise<void> {
    this.managed.clear()
    for (const driver of this.runtimeDrivers.values()) driver.dispose()
    this.runtimeDrivers.clear()
    await this.fiber?.dispose()
    this.fiber = undefined
    this.plc = undefined
  }

  private requirePlc(): Plc4x {
    if (this.plc === undefined) throw new Error('PLC 运行时已关闭')
    return this.plc
  }
}
