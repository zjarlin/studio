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
  /**
   * 样本带**显式** `id` 时按 id 去重：已存在就跳过（遥测记录不可变，先到的为准）。
   *
   * 缺省 `true`。这条是「直接轮询后端 `/page` 端点」能成立的前提：同一批记录会被反复
   * 拉回来，没有去重的话表格会不断重复自己。自己生成的 id 不受影响（每次都是新的）。
   */
  readonly dedupeById?: boolean
  /**
   * 最多保留多少条记录，超出丢弃最旧的；缺省 50000，传 `0` 表示不限制。
   *
   * 浏览器内存里放的是「看得见的窗口」，不是历史库 —— 无界增长最终会把页面拖死。
   */
  readonly maxRecords?: number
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
  /** 已经见过的**显式** id；`undefined` 表示尚未从初始记录建索引。 */
  private knownIds: Set<string> | undefined

  constructor(private readonly options: MemoryDeviceCollectionOptions = {}) {
    // 构造期就要执行窗口上限：只靠 push() 截断会让传入的超大 initial 一直占着内存，
    // 而页面在第一次采集前就已经把这份历史读进来了。
    this.records = trimToLimit([...(options.initial ?? [])], this.options.maxRecords ?? DEFAULT_MAX_RECORDS).records
  }

  /**
   * 收入一批采集样本，返回真正新增的记录条数。
   *
   * 返回 0 表示这一批全是重复记录（见 {@link MemoryDeviceCollectionOptions.dedupeById}），
   * 此时不会唤醒任何一个监听器 —— 轮询后端已经读过的数据不应该让页面白刷一次。
   * 返回值可以忽略：`DeviceCollectionSink.push()` 只要求 `void`。
   */
  push(batch: DeviceCollectionBatch): number {
    const collectedAt = normalizeTime(batch.collectedAt, () => this.options.now?.() ?? new Date())
    const fresh = batch.samples.map((sample) => this.toRecord(sample, batch, collectedAt))
    // 只有样本自己带 id 才是「外部真源的标识」，才需要去重。
    const rows = this.dedupe(
      fresh,
      batch.samples.map((sample) => sample.id !== undefined && sample.id !== null)
    )
    if (rows.length === 0) return 0
    this.records.push(...rows)
    const trimmed = trimToLimit(this.records, this.options.maxRecords ?? DEFAULT_MAX_RECORDS)
    this.records = trimmed.records
    // 去重索引必须跟着窗口一起回收：只截断 records 会让 knownIds 无限增长，
    // 长时间运行时内存仍是一路往上涨。只删除被窗口淘汰的 id，避免每次 push
    // 都重建整张索引（稳态下每次只淘汰一条）。
    if (this.knownIds !== undefined) {
      for (const record of trimmed.dropped) this.knownIds.delete(String(record.id))
    }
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
    return rows.length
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
    this.knownIds = undefined
  }

  /**
   * 只对样本**自带** id 的记录去重：那是外部真源的标识，重复拉回来是同一行。
   * 自己生成的 id 每次都是新的，天然不重复。
   */
  private dedupe(rows: readonly IotDeviceDataRecord[], explicit: readonly boolean[]): IotDeviceDataRecord[] {
    if (this.options.dedupeById === false) return [...rows]
    if (this.knownIds === undefined) {
      this.knownIds = new Set(this.records.map((record) => String(record.id)))
    }
    const accepted: IotDeviceDataRecord[] = []
    const pending = new Set<string>()
    rows.forEach((row, index) => {
      if (!explicit[index]) {
        accepted.push(row)
        return
      }
      const key = String(row.id)
      if (this.knownIds?.has(key) || pending.has(key)) return
      pending.add(key)
      accepted.push(row)
    })
    for (const key of pending) this.knownIds.add(key)
    return accepted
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

/** 只保留最新的 `maxRecords` 条；`0` 或非法值表示不限制。 */
function trimToLimit(
  records: IotDeviceDataRecord[],
  maxRecords: number
): { readonly records: IotDeviceDataRecord[]; readonly dropped: readonly IotDeviceDataRecord[] } {
  if (!Number.isFinite(maxRecords) || maxRecords <= 0) return { records, dropped: [] }
  const limit = Math.floor(maxRecords)
  if (records.length <= limit) return { records, dropped: [] }
  const cut = records.length - limit
  return { records: records.slice(cut), dropped: records.slice(0, cut) }
}

/** 内存里默认最多保留的记录条数；只保「看得见的窗口」，不是历史库。 */
export const DEFAULT_MAX_RECORDS = 50_000

export function createMemoryDeviceCollection(
  initialOrOptions: readonly IotDeviceDataRecord[] | MemoryDeviceCollectionOptions = {}
): MemoryDeviceCollection {
  const options: MemoryDeviceCollectionOptions = Array.isArray(initialOrOptions)
    ? { initial: initialOrOptions as readonly IotDeviceDataRecord[] }
    : (initialOrOptions as MemoryDeviceCollectionOptions)
  return new MemoryDeviceCollection(options)
}
