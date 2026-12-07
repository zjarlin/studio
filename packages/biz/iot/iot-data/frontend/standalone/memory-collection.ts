import type {
  DeviceCollectionBatch,
  DeviceCollectionListener,
  DeviceCollectionSample,
  DeviceCollectionSpi,
  DeviceCollectionSink,
  DeviceDataQuery,
  EntityId,
  IotDeviceDataRecord
} from '../../shared/index.ts'
import { normalizeQuery, pageRecords } from './query.ts'

export interface MemoryDeviceCollectionOptions {
  readonly initial?: readonly IotDeviceDataRecord[]
  /** 采集时间缺省值；测试可以注入固定时钟。 */
  readonly now?: () => Date | number | string
  /** 记录 id 生成器；缺省用时间戳 + 单调序号。 */
  readonly idFactory?: () => EntityId
}

/** 采集值统一落成文本：后端列是文本，页面只做展示。 */
export function stringifySampleValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  if (value instanceof Date) return value.toISOString()
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function normalizeTime(value: unknown, fallback: () => Date | number | string): string {
  const source = value === undefined || value === null || value === '' ? fallback() : value
  const date = source instanceof Date ? source : new Date(source as string | number)
  return Number.isNaN(date.getTime()) ? String(source) : date.toISOString()
}

/**
 * 零依赖的内存采集实现。
 *
 * 两个用途：
 * - **演示 / 测试**：`createIotData()` 不传 `collection` 时默认用它，页面立刻能跑；
 * - **采集回调缓冲区**：消费方已经有 MQTT/Modbus/worker 采集循环时，直接
 *   `collection.push(batch)`，页面和 `onCollected` 钩子都会收到同一批数据。
 *
 * 它不持久化：刷新页面就丢。要持久化就实现 `store` 或以外部数据库为真源的
 * {@link DeviceCollectionSpi}（`createHttpDeviceCollection` 是后者的现成适配器）。
 */
export class MemoryDeviceCollection implements DeviceCollectionSpi, DeviceCollectionSink {
  private records: IotDeviceDataRecord[]
  private readonly listeners = new Set<DeviceCollectionListener>()
  private sequence = 0

  constructor(private readonly options: MemoryDeviceCollectionOptions = {}) {
    this.records = [...(options.initial ?? [])]
  }

  push(batch: DeviceCollectionBatch): void {
    const collectedAt = normalizeTime(batch.collectedAt, () => this.options.now?.() ?? new Date())
    const rows = batch.samples.map((sample) => this.toRecord(sample, batch, collectedAt))
    if (rows.length === 0) return
    this.records.push(...rows)
    for (const listener of [...this.listeners]) {
      try {
        const result = listener(batch)
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch((error) => this.reportListenerError(error))
        }
      } catch (error) {
        this.reportListenerError(error)
      }
    }
  }

  subscribe(listener: DeviceCollectionListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async page(query: DeviceDataQuery = {}) {
    return pageRecords(this.records, normalizeQuery(query))
  }

  async get(id: EntityId): Promise<IotDeviceDataRecord | undefined> {
    return this.records.find((record) => String(record.id) === String(id))
  }

  async list(query: DeviceDataQuery = {}): Promise<readonly IotDeviceDataRecord[]> {
    return pageRecords(this.records, { ...normalizeQuery(query), pageNo: 1, pageSize: Number.MAX_SAFE_INTEGER }).list
  }

  snapshot(): readonly IotDeviceDataRecord[] {
    return [...this.records]
  }

  clear(): void {
    this.records = []
    this.sequence = 0
  }

  private reportListenerError(error: unknown): void {
    console.error('[iot-data] 设备采集回调失败', error)
  }

  private nextId(): EntityId {
    const now = this.options.now?.() ?? new Date()
    const stamp = now instanceof Date ? now.getTime() : new Date(now).getTime()
    this.sequence += 1
    return `${Number.isFinite(stamp) ? stamp : Date.now()}-${this.sequence}`
  }

  private toRecord(
    sample: DeviceCollectionSample,
    batch: DeviceCollectionBatch,
    collectedAt: string
  ): IotDeviceDataRecord {
    return {
      id: sample.id ?? this.options.idFactory?.() ?? this.nextId(),
      deviceId: sample.deviceId ?? batch.deviceId,
      attributeKey: sample.attributeKey,
      attributeValue: stringifySampleValue(sample.attributeValue),
      description: sample.description,
      uploadTime: normalizeTime(sample.uploadTime, () => collectedAt)
    }
  }
}

export function createMemoryDeviceCollection(
  initialOrOptions: readonly IotDeviceDataRecord[] | MemoryDeviceCollectionOptions = {}
): MemoryDeviceCollection {
  const options: MemoryDeviceCollectionOptions = Array.isArray(initialOrOptions)
    ? { initial: initialOrOptions as readonly IotDeviceDataRecord[] }
    : (initialOrOptions as MemoryDeviceCollectionOptions)
  return new MemoryDeviceCollection(options)
}
