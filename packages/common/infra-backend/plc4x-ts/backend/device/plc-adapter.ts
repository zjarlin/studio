/**
 * 一问一答（寄存器）协议 → `DeviceClient` 适配器。
 *
 * plc4x-ts 的 `PlcConnection` 是**内部实现面**（面向点表：`read(tagId)` 的入参是
 * 注册过的点位 id，返回 `PlcSample`，`quality: "good" | "bad"`）；`DeviceSession` 是
 * 对外统一抽象（入参是点位地址原文，返回 `DeviceReading`，`quality: "OK" | ...`）。
 * 两种形状的口径由本文件一处转换，采集、试读、指令三条链路共用同一份。
 * `PlcConnection` 不出现在业务代码里：只在本文件被 `Pick` 成 `PlcConnectionLike`。
 */
import type { PlcConnection } from '../index.ts'
import type { PlcSample, PlcTag } from '../../shared/index.ts'
import type {
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceClient,
  DeviceConnectionLike,
  DeviceReading,
  DeviceSession,
} from '../../shared/device/contract.ts'

/** `PlcConnection` 的活动面（`Plc4x.create*()` 的返回都满足）。 */
export type PlcConnectionLike = Pick<PlcConnection, 'readMany' | 'write' | 'close' | 'registerTags' | 'state'> & {
  readonly scanAddresses?: PlcConnection['scanAddresses']
}

/**
 * 一问一答连接的注入面。
 *
 * `tagOf` 把「一条连接的一个地址 + 方向」换算成 `PlcTag`：地址语法在驱动手里
 * （平台点位换算与源码驱动的 `convertAddress` 都在业务侧），适配器不自己猜。
 */
export interface PlcDeviceConnectionOptions {
  readonly tagOf: (connection: DeviceConnectionLike, address: string, direction: 'read' | 'write') => PlcTag | undefined
}

/**
 * `PlcSample` → `DeviceReading`。
 *
 * `quality: "good"` 映射成 `"OK"`；失败时 `value` 是 `null`（不是 0/false），
 * 错误信息与 `PlcErrorInfo.code` 一并带出。字段形状与 `@zjarlin/plc4x-ts/shared` 的
 * `readingOfSample()`（含工程换算）同口径 —— 那边是库里的唯一真源，这里只做
 * 「没有工程换算的那一步」，业务侧再用 `readingWithEngineering()` 补上，避免两套换算。
 */
export function readingOfPlcSample(sample: PlcSample): DeviceReading {
  const good = sample.quality === 'good'
  const sourceTimeMillis = sample.sourceTimestamp === undefined
    ? undefined
    : Date.parse(sample.sourceTimestamp)
  return {
    value: good ? sample.value : null,
    rawValue: sample.value ?? null,
    quality: good ? 'OK' : (sample.error?.code ?? 'BAD'),
    ...(sourceTimeMillis === undefined || Number.isNaN(sourceTimeMillis) ? {} : { sourceTimeMillis }),
    ...(sample.error?.message === undefined ? {} : { error: sample.error.message }),
  }
}

/**
 * 一条一问一答连接对应的 `DeviceSession`。
 *
 * `subscribe(addresses)` 把地址换算成 `PlcTag` 注册进连接；`read(addresses)` 按地址
 * 找已注册 tag 批量读，找不到就现算一次并注册 —— 「没有先 subscribe 就 read」的
 * 调用方（试读、指令单点写）也成立，与订阅型协议「read 未命中缓存才直读」同一语义。
 * `readMany` 走插件的批量接口（Modbus/S7 会在会话层合并报文）。
 */
export class PlcDeviceSession implements DeviceSession {
  private readonly tags = new Map<string, PlcTag>()
  private closed = false

  constructor(
    private readonly connection: DeviceConnectionLike,
    private readonly plc: PlcConnectionLike,
    private readonly options: PlcDeviceConnectionOptions,
  ) {}

  async connect(): Promise<void> {
    this.ensureOpen()
  }

  async subscribe(addresses: readonly string[]): Promise<void> {
    this.ensureOpen()
    for (const address of addresses) this.tag(address, 'read')
  }

  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    this.ensureOpen()
    const targets = addresses.map((address) => this.tag(address, 'read').id)
    const samples = await this.plc.readMany(targets)
    return samples.map((sample) => readingOfPlcSample(sample))
  }

  async write(address: string, value: unknown): Promise<void> {
    this.ensureOpen()
    const tag = this.tag(address, 'write')
    const sample = await this.plc.write(tag.id, value as never)
    if (sample.quality !== 'good') {
      throw new Error(
        sample.error === undefined
          ? `设备返回 ${sample.quality}`
          : `${sample.error.code}: ${sample.error.message}`,
      )
    }
  }

  isConnected(): boolean {
    return !this.closed && this.plc.state !== 'closed'
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.plc.close()
  }

  async scanAddresses(options: DeviceAddressScanOptions = {}): Promise<DeviceAddressScanResult> {
    this.ensureOpen()
    if (this.plc.scanAddresses === undefined) {
      throw new Error(`协议 ${this.connection.driverId || this.connection.protocolCode} 不支持地址扫描`)
    }
    return await this.plc.scanAddresses(options)
  }

  private ensureOpen(): void {
    if (this.closed) throw new Error(`设备会话 ${this.connection.id ?? this.connection.name} 已关闭`)
  }

  /** 地址 → tag；同一地址反复订阅命中同一个 tag，批量读才能按 id 取回。 */
  private tag(address: string, direction: 'read' | 'write'): PlcTag {
    const key = `${direction}\u0000${address}`
    const existing = this.tags.get(key)
    if (existing !== undefined) return existing
    const tag = this.options.tagOf(this.connection, address, direction)
    if (tag === undefined) {
      throw new Error(`地址 ${address} 无法换算为${direction === 'write' ? '写入' : '读取'}点位`)
    }
    this.plc.registerTags([tag])
    this.tags.set(key, tag)
    return tag
  }
}

/** 一问一答协议的 `DeviceClient`：`driverIds` 同时收 `protocol` 与 `plc4x:<protocol>`。 */
export function createPlcDeviceClient(
  driverIds: readonly string[],
  open: (connection: DeviceConnectionLike, timeoutMs: number) => PlcConnectionLike,
  options: PlcDeviceConnectionOptions,
): DeviceClient {
  return {
    driverIds,
    supportsAddressScan: true,
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      return new PlcDeviceSession(connection, open(connection, timeoutMs), options)
    },
  }
}
