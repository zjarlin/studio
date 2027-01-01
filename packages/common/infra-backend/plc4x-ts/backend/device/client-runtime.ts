/**
 * 采集模块的唯一协议运行时（统一入口）：一个 `DeviceClientRuntime` 管全部连接。
 *
 * 所有协议在这里都是 `DeviceClient`：
 * - 订阅型：MQTT / OPC UA / IEC104 的协议包各自实现 `DeviceSession`；
 * - 一问一答：plc4x-ts 的 `PlcDriver` 经 `createPlcDeviceClient()` 适配成
 *   `DeviceSession`（底层仍走 `PlcConnection` 的批量读写与字节编解码）。
 *
 * 一套会话表、一套 `supports*` 能力判断、一套读写路径：采集、试读、指令、事件
 * 订阅与推送接入都只调本运行时，不再按协议分两条。
 *
 * 连接参数只有一份——`DeviceConnectionLike`：`connectionString` 就是各协议的 URI
 * （`modbus-tcp://…`、`opc.tcp://…`、`mqtt:tcp://…`、`iec-60870-5-104:tcp://…`），
 * 表单与保存校验也只认它。
 */
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Plc4x, loadDriverSource } from '../index.ts'
import type { PlcDriver, PlcDriverDescriptor } from '../index.ts'
import type { PlcHealth, PlcTag } from '../../shared/index.ts'
import type {
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
  DeviceEventSubscriptionHandle,
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
  DeviceFrame,
  DeviceFrameSubscription,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceReading,
  DeviceSession,
  DeviceWriteAckOptions,
  DeviceWriteResult,
} from '../../shared/device/contract.ts'
import { DeviceClientRuntime } from './runtime.ts'
import { createPlcDeviceClient } from './plc-adapter.ts'

/**
 * 平台点位地址 → `PlcTag` 的注入点。
 *
 * 一问一答协议的地址语法在驱动手里（平台点位换算与源码驱动的 `convertAddress`
 * 都在业务侧），同一地址读/写方向可能不同。运行时只认这个端口，不猜地址语法。
 */
export interface ClientAddressResolver {
  readonly tagOf: (
    connection: DeviceConnectionLike,
    address: string,
    direction: 'read' | 'write',
  ) => PlcTag | undefined
}

/** 运行期源码驱动（持久化行 → 装载输入的最小形状）。 */
export interface ClientRuntimeDriverSource {
  readonly protocol: string
  readonly source: string
  readonly version: number
  readonly hash: string
}

/** 运行期源码驱动同步结果（worker 用来记账与打日志）。 */
export interface RuntimeDriverSyncResult {
  readonly added: readonly string[]
  readonly replaced: readonly string[]
  readonly removed: readonly string[]
  readonly failed: readonly { readonly protocol: string; readonly error: string }[]
}

export interface ClientRuntimeOptions {
  /** 一问一答协议的地址换算；缺省时这些协议读/写会明确报错，而不是静默返回空值。 */
  readonly addresses?: ClientAddressResolver
  /** 订阅型协议客户端（MQTT / OPC UA / IEC104）。 */
  readonly clients?: readonly DeviceClient[]
  /** 一问一答连接超时缺省值。 */
  readonly plcTimeoutMillis?: number
  /** 启用的运行期源码驱动；缺省只有内置驱动。 */
  readonly runtimeDrivers?: readonly ClientRuntimeDriverSource[]
}

interface InstalledDriver {
  readonly driver: PlcDriver
  readonly dispose: () => void
  readonly version: number
  readonly hash: string
  /** 注册进 `DeviceClientRuntime` 的 `DeviceClient`（换版/停用时摘掉）。 */
  readonly client: DeviceClient
}

/**
 * 统一协议运行时：`DeviceClientRuntime` + `Plc4x`（一问一答驱动注册表与连接池）。
 *
 * `Protocols` 的写法与 `Plc4x` 同口径：内置驱动 + 运行期源码驱动。
 */
export class ClientRuntime {
  private readonly runtime: DeviceClientRuntime
  private readonly addresses: ClientAddressResolver
  private readonly installed = new Map<string, InstalledDriver>()
  private disposed = false
  /** 壳运行时的生命周期归调用方；由 `fromDevices()` 才会是 `undefined`。 */
  private readonly fiber: Fiber | undefined
  /** `fromDevices()` 出来的壳没有 `Plc4x`（驱动面不可用）。 */
  private readonly plc: Plc4x | undefined

  private constructor(
    fiber: Fiber | undefined,
    plc: Plc4x | undefined,
    runtime: DeviceClientRuntime,
    addresses: ClientAddressResolver,
  ) {
    this.fiber = fiber
    this.plc = plc
    this.runtime = runtime
    this.addresses = addresses
  }

  /**
   * 装配一个统一运行时：内置 plc4x 驱动（一问一答）+ 传入的订阅型客户端。
   *
   * `runtimeDrivers` 在返回前装载完毕；装载失败的条目**跳过并记账**（源码驱动的
   * 坏草稿不能把整个采集 worker 打挂，调用方用 `syncRuntimeDrivers()` 看结果）。
   */
  static async open(options: ClientRuntimeOptions = {}): Promise<ClientRuntime> {
    const ctx = new Context()
    const fiber = await ctx.plugin(Plc4x, {
      enabled: [],
      timeoutMs: options.plcTimeoutMillis ?? 3_000,
    })
    const plc = ctx.get('plc')
    if (plc === undefined) throw new Error('PLC 服务未就绪')
    const addresses: ClientAddressResolver = options.addresses ?? {
      tagOf: () => {
        throw new Error('未配置一问一答地址换算（ClientAddressResolver）')
      },
    }
    const runtime = new DeviceClientRuntime(options.clients ?? [])
    const opened = new ClientRuntime(fiber, plc, runtime, addresses)
    for (const protocol of plc.protocols()) {
      const driver = plc.driver(protocol)
      if (driver === undefined) throw new Error(`PLC 驱动 ${protocol} 未注册`)
      runtime.register(opened.plcClientOf(driver))
    }
    const result = await opened.syncRuntimeDrivers(options.runtimeDrivers ?? [])
    if (result.failed.length > 0) {
      plc.onLog('warn', '启动时部分源码驱动未能装载，已跳过', { failed: result.failed })
    }
    return opened
  }

  /** 底层会话表（含静态分派面 `supportsEvents` 等）；业务只读不注册。 */
  get devices(): DeviceClientRuntime {
    return this.runtime
  }

  /**
   * 只包一张会话表、没有 `Plc4x` 驱动注册表的轻量运行时（测试夹具 / 复用已有表）。
   * 一问一答协议在这种实例上不注册，`protocols()` 为空；生命周期由调用方管。
   */
  static fromDevices(devices: DeviceClientRuntime): ClientRuntime {
    return new ClientRuntime(undefined, undefined, devices, {
      tagOf: () => {
        throw new Error('ClientRuntime.fromDevices() 不装配一问一答驱动')
      },
    })
  }

  /** 这条连接是否归运行时认领（含源码驱动）。 */
  supports(connection: DeviceConnectionLike): boolean {
    return this.runtime.supports(connection)
  }

  /** 该连接是否声明了原生结构化事件能力；不建链。 */
  supportsEvents(connection: DeviceConnectionLike): boolean {
    return this.runtime.supportsEvents(connection)
  }

  /** 该连接是否声明了原始帧流能力；不建链。 */
  supportsFrames(connection: DeviceConnectionLike): boolean {
    return this.runtime.supportsFrames(connection)
  }

  /** 该连接是否声明了地址扫描能力；不建链。 */
  supportsAddressScan(connection: DeviceConnectionLike): boolean {
    return this.runtime.supportsAddressScan(connection)
  }

  /** 某连接当前会话是否仍可用；没有会话或已断开时返回 false。 */
  isConnected(connection: DeviceConnectionLike): boolean {
    return this.runtime.isConnected(connection)
  }

  async read(connection: DeviceConnectionLike, address: string): Promise<DeviceReading> {
    return await this.runtime.read(connection, address)
  }

  async readMany(connection: DeviceConnectionLike, addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    return await this.runtime.readMany(connection, addresses)
  }

  async write(connection: DeviceConnectionLike, address: string, value: unknown): Promise<void> {
    await this.runtime.write(connection, address, value)
  }

  async writeAndWait(
    connection: DeviceConnectionLike,
    address: string,
    value: unknown,
    options: DeviceWriteAckOptions,
  ): Promise<DeviceWriteResult> {
    return await this.runtime.writeAndWait(connection, address, value, options)
  }

  async invoke(connection: DeviceConnectionLike, request: DeviceInvocation): Promise<DeviceInvocationResult> {
    return await this.runtime.invoke(connection, request)
  }

  async subscribeEvents(
    connection: DeviceConnectionLike,
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceEventSubscriptionHandle> {
    return await this.runtime.subscribeEvents(connection, subscription, onEvent, signal)
  }

  async browseEventTypes(
    connection: DeviceConnectionLike,
    options?: DeviceEventTypeBrowseOptions,
  ): Promise<DeviceEventTypeNode> {
    return await this.runtime.browseEventTypes(connection, options)
  }

  async scanAddresses(
    connection: DeviceConnectionLike,
    options?: DeviceAddressScanOptions,
  ): Promise<DeviceAddressScanResult> {
    return await this.runtime.scanAddresses(connection, options)
  }

  async subscribeFrames(
    connection: DeviceConnectionLike,
    topics: readonly string[],
    onFrame: (frame: DeviceFrame) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceFrameSubscription> {
    return await this.runtime.subscribeFrames(connection, topics, onFrame, signal)
  }

  /** 关闭某连接的活动会话。 */
  async close(connectionId: string): Promise<void> {
    await this.runtime.close(connectionId)
  }

  /** 当前生效协议名（内置 + 运行期源码驱动）；壳运行时为空表。 */
  protocols(): readonly string[] {
    return this.plc?.protocols() ?? []
  }

  /** 当前生效的驱动声明（内置 + 源码）；目录与保存期校验读这一份。 */
  describeDrivers(): readonly PlcDriverDescriptor[] {
    return this.plc?.describeDrivers() ?? []
  }

  /** 按协议取当前生效的驱动本体；未注册时 `undefined`。 */
  driverOf(protocol: string): PlcDriver | undefined {
    return this.plc?.driver(protocol)
  }

  /** 试连一条 URI（三档结论、不抛、不进连接池）；壳运行时没有驱动可试。 */
  async probe(uri: string): Promise<PlcHealth> {
    if (this.plc === undefined) throw new Error('ClientRuntime.fromDevices() 不装配驱动，无法试连')
    return await this.plc.probe(uri)
  }

  /**
   * 运行期同步：worker 定时把启用的源码驱动集合交过来。
   *
   * 新增/换版/停用都在这里对齐；换版或停用前先关掉该协议的活动连接（它们持有旧
   * 驱动对象），否则采集会继续用旧实现直到下次掉线。
   */
  async syncRuntimeDrivers(sources: readonly ClientRuntimeDriverSource[]): Promise<RuntimeDriverSyncResult> {
    const plc = this.plc
    if (plc === undefined) throw new Error('ClientRuntime.fromDevices() 不装配驱动，无法同步源码驱动')
    const wanted = new Map(sources.map((item) => [item.protocol, item]))
    const added: string[] = []
    const replaced: string[] = []
    const removed: string[] = []
    const failed: { readonly protocol: string; readonly error: string }[] = []

    for (const protocol of [...this.installed.keys()].sort()) {
      if (wanted.has(protocol)) continue
      if (await this.unregister(protocol)) {
        removed.push(protocol)
        plc.onLog('info', `已停用源码驱动 ${protocol}`, {})
      }
    }
    for (const item of [...sources].sort((a, b) => a.protocol.localeCompare(b.protocol))) {
      const existing = this.installed.get(item.protocol)
      if (existing !== undefined && existing.version === item.version && existing.hash === item.hash) continue
      try {
        if (plc.protocols().includes(item.protocol) && existing === undefined) {
          throw new Error(`协议 ${item.protocol} 已由内置驱动占用，拒绝静默覆盖`)
        }
        const { driver, descriptor } = await loadDriverSource(item.source, {
          filename: `runtime-driver-${item.protocol}-v${item.version}.ts`,
        })
        if (descriptor.protocol !== item.protocol) {
          throw new Error(`源码声明的协议 ${descriptor.protocol} 与持久化协议 ${item.protocol} 不一致`)
        }
        if (existing !== undefined) await this.unregister(item.protocol)
        const dispose = plc.register(driver)
        const client = this.plcClientOf(driver)
        this.runtime.register(client)
        this.installed.set(item.protocol, { driver, dispose, version: item.version, hash: item.hash, client })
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

  /** 关闭使用指定协议的活动连接；返回关了几条。 */
  async closeProtocol(protocol: string): Promise<number> {
    let count = 0
    for (const id of this.runtime.list()) {
      // 一问一答连接的协议名从 `Plc4x` 连接池读回；订阅型连接不在池里，跳过。
      const connection = this.plc?.get(id)
      if (connection === undefined || connection.protocol !== protocol) continue
      await this.runtime.close(id)
      count += 1
    }
    return count
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    await this.runtime.dispose()
    for (const entry of this.installed.values()) entry.dispose()
    this.installed.clear()
    await this.fiber?.dispose()
  }


  private async unregister(protocol: string): Promise<boolean> {
    const entry = this.installed.get(protocol)
    if (entry === undefined) return false
    this.installed.delete(protocol)
    await this.closeProtocol(protocol)
    this.runtime.unregister(entry.client)
    entry.dispose()
    return true
  }

  /** 一问一答驱动 → `DeviceClient`（内置与运行期源码驱动同一构造口径）。 */
  private plcClientOf(driver: PlcDriver): DeviceClient {
    const plc = this.plc
    if (plc === undefined) throw new Error('ClientRuntime.fromDevices() 不装配驱动')
    return createPlcDeviceClient(
      [driver.protocol, `plc4x:${driver.protocol}`],
      (connection) => plc.createFromConnectionString(connection.connectionString, {
        name: connection.id ?? connection.name,
        tags: [],
      }),
      this.addresses,
    )
  }
}
