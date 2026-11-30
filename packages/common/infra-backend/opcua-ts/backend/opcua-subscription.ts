/**
 * OPC UA 订阅管理层：OBSERVE（数据变化）与 EVENTS（结构化事件）共用的会话级封装。
 *
 * 一个 ClientSession 只建一个 ClientSubscription（250ms 发布周期，对齐 Kotlin
 * `NodeSubscriptions` 的 250.0），所有监控项挂在其上；会话关闭时统一 terminate，
 * 不把监控项泄漏到已重建的旧会话。
 *
 * - OBSERVE：`monitor({attributeId: Value})` + `on('changed', DataValue)`，把最新值
 *   写进会话内缓存；`OpcUaSession.read()` 命中缓存即返回，未命中（首帧/新点位）
 *   才直读并回填。缓存只在此会话生命周期内有效，会话重建自然清空。
 * - EVENTS：`monitor({attributeId: EventNotifier}, filter: EventFilter)` +
 *   `on('changed', Variant[])`，按字段名顺序归一成 Record 交给回调。
 *
 * 只 import 细粒度包 node-opcua-client（其 index 已 re-export node-opcua-service-filter
 * 与 node-opcua-nodeid），不碰 umbrella `node-opcua`。
 */
import {
  AttributeIds,
  TimestampsToReturn,
  StatusCodes,
  Variant,
  constructEventFilter,
  type ClientSession,
  type ClientSubscription,
  type ClientMonitoredItem,
  type DataValue,
} from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import type { DeviceEvent, DeviceEventSubscription, DeviceReading } from '@zjarlin/device-client-ts/shared'
import { neutralValue } from '../shared/node-values.ts'

const PUBLISHING_INTERVAL_MS = 250

/** 事件字段缺省集，与 Kotlin `NodeSubscriptions.DEFAULT_EVENT_FIELDS` 对齐。 */
const DEFAULT_EVENT_FIELDS = ['EventId', 'EventType', 'SourceName', 'Time', 'Message', 'Severity'] as const

function statusText(status: { toString(): string } | undefined): string {
  return status?.toString() ?? 'OK'
}

function isGood(status: { value: number } | undefined): boolean {
  if (status === undefined) return true
  return status.value === StatusCodes.Good.value || statusText(status) === 'OK'
}

/** 把 node-opcua 的 DataValue 归一成平台 DeviceReading（与直读口径一致）。 */
export function dataValueToReading(dv: DataValue | undefined): DeviceReading {
  if (dv === undefined) return { value: null, rawValue: null, quality: 'NO_DATA', error: '订阅未返回数据值' }
  if (!isGood(dv.statusCode)) {
    const quality = statusText(dv.statusCode)
    return { value: null, rawValue: null, quality, error: `读取失败：${quality}` }
  }
  const sourceTimeMillis = dv.sourceTimestamp?.getTime()
  return {
    value: neutralValue(dv.value?.value),
    rawValue: dv.value?.value,
    quality: 'OK',
    ...(sourceTimeMillis === undefined ? {} : { sourceTimeMillis }),
  }
}

export class OpcUaSubscriptionManager {
  private subscription: ClientSubscription | undefined
  private readonly observed = new Map<string, ClientMonitoredItem>()
  private readonly cache = new Map<string, DeviceReading>()

  constructor(private readonly session: ClientSession) {}

  /** 会话内最新值；未订阅或首帧未到时返回 undefined，由 read 走直读兜底。 */
  cached(address: string): DeviceReading | undefined {
    return this.cache.get(address)
  }

  /** 已建立的数据变化监控地址集合，供 subscribe 去重。 */
  observedAddresses(): readonly string[] {
    return [...this.observed.keys()]
  }

  /**
   * 为点位建立数据变化监控项；重复地址跳过，避免 ensure 每轮重建监控项。
   * 首个监控项建立时才懒建 subscription。
   */
  async observe(addresses: readonly string[]): Promise<void> {
    const fresh = addresses.filter((address) => address.trim() !== '' && !this.observed.has(address))
    if (fresh.length === 0) return
    const sub = await this.ensureSubscription()
    for (const address of fresh) {
      const item = await sub.monitor(
        { nodeId: resolveNodeId(address), attributeId: AttributeIds.Value },
        { samplingInterval: 0, queueSize: 1, discardOldest: true },
        TimestampsToReturn.Both,
      )
      item.on('changed', (dataValue: DataValue) => {
        this.cache.set(address, dataValueToReading(dataValue))
      })
      item.on('err', (message: string) => {
        this.cache.set(address, {
          value: null,
          rawValue: null,
          quality: 'BAD',
          error: `监控项错误：${message}`,
        })
      })
      this.observed.set(address, item)
    }
  }

  /** 直读结果回填缓存，保证首帧与订阅推送走同一条读路径。 */
  put(address: string, reading: DeviceReading): void {
    this.cache.set(address, reading)
  }

  /**
   * 订阅结构化事件，返回取消函数。取消只 terminate 本次监控项，不影响数据变化监控。
   * 字段按声明顺序映射：缺省时用 DEFAULT_EVENT_FIELDS。
   */
  async subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
  ): Promise<() => Promise<void>> {
    const address = subscription.address
    if (address.trim() === '') throw new Error('OPC UA 事件订阅缺少事件源地址')
    const fields = subscription.fields.length > 0 ? [...subscription.fields] : [...DEFAULT_EVENT_FIELDS]
    const filter = constructEventFilter(fields)
    const sub = await this.ensureSubscription()
    const item = await sub.monitor(
      { nodeId: resolveNodeId(address), attributeId: AttributeIds.EventNotifier },
      { samplingInterval: 0, filter, queueSize: 100, discardOldest: true },
      TimestampsToReturn.Neither,
    )
    item.on('changed', (eventFields: Variant[]) => {
      const data: Record<string, unknown> = {}
      fields.forEach((field, index) => {
        data[field] = neutralValue(eventFields[index]?.value)
      })
      void onEvent({ data })
    })
    let cancelled = false
    return async () => {
      if (cancelled) return
      cancelled = true
      await item.terminate().catch(() => undefined)
    }
  }

  /** 会话关闭时调用：terminate 整个 subscription，连带所有监控项。 */
  async dispose(): Promise<void> {
    this.observed.clear()
    this.cache.clear()
    const sub = this.subscription
    this.subscription = undefined
    if (sub !== undefined) await sub.terminate().catch(() => undefined)
  }

  private async ensureSubscription(): Promise<ClientSubscription> {
    if (this.subscription !== undefined) return this.subscription
    const sub = await this.session.createSubscription2({
      requestedPublishingInterval: PUBLISHING_INTERVAL_MS,
      requestedLifetimeCount: 240,
      requestedMaxKeepAliveCount: 12,
      maxNotificationsPerPublish: 100,
      publishingEnabled: true,
      priority: 10,
    })
    this.subscription = sub
    return sub
  }
}
