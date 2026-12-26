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
  ContentFilter,
  EventFilter,
  makeContentFilter,
  ofType,
  or,
  QualifiedName,
  SimpleAttributeOperand,
  TimestampsToReturn,
  StatusCodes,
  Variant,
  type ClientSession,
  type ClientSubscription,
  type ClientMonitoredItem,
  type DataValue,
  type StatusCode,
} from 'node-opcua-client'
import { NodeId, resolveNodeId } from 'node-opcua-nodeid'
import type {
  DeviceEvent,
  DeviceEventSubscription,
  DeviceReading,
} from '../../shared/device/index.ts'
import { DeviceEventConfigurationError } from '../../shared/device/contract.ts'
import type { DeviceEventSubscriptionHandle } from '../../shared/device/contract.ts'
import { opcUaEventBrowsePath } from '../../shared/opcua/event-fields.ts'
import { neutralValue, neutralVariantValue } from '../../shared/opcua/node-values.ts'

const PUBLISHING_INTERVAL_MS = 250

/** 事件字段缺省集，与 Kotlin `NodeSubscriptions.DEFAULT_EVENT_FIELDS` 对齐。 */
const DEFAULT_EVENT_FIELDS = ['EventId', 'EventType', 'SourceName', 'Time', 'Message', 'Severity'] as const

/** 服务端明确表示配置无效的 Good 以外状态；网络与容量错误不在此集合。 */
const PERMANENT_EVENT_STATUS = new Set([
  'BadNodeIdUnknown',
  'BadNodeIdInvalid',
  'BadNodeIdRejected',
  'BadAttributeIdInvalid',
  'BadNotReadable',
  'BadNotWritable',
  'BadBrowseNameInvalid',
  'BadTypeDefinitionInvalid',
  'BadFilterNotAllowed',
  'BadEventFilterInvalid',
  'BadFilterElementInvalid',
  'BadFilterOperandInvalid',
  'BadFilterOperatorInvalid',
  'BadMonitoringModeInvalid',
  'BadUserAccessDenied',
  'BadSecurityModeInsufficient',
  'BadSecurityPolicyRejected',
  'BadCertificateInvalid',
  'BadCertificateUntrusted',
])

/** 归一协议事件的字段列表；缺失沿用默认集，非字符串数组在发请求前明确拒绝。 */
function eventFieldsOf(value: unknown): string[] {
  if (value === undefined || value === null) return [...DEFAULT_EVENT_FIELDS]
  if (!Array.isArray(value)) throw new Error('OPC UA 事件字段必须是字符串数组')
  const fields = Array.from(value)
  if (!fields.every((field) => typeof field === 'string')) {
    throw new Error('OPC UA 事件字段必须是字符串数组')
  }
  return fields.length > 0 ? fields : [...DEFAULT_EVENT_FIELDS]
}

/** 事件类型 NodeId 列表；缺省表示不过滤，坏值在建 subscription 前拒绝。 */
function eventTypesOf(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error('OPC UA 事件类型必须是字符串数组')
  const types: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') throw new Error('OPC UA 事件类型必须是字符串数组')
    const type = item.trim()
    if (type === '') throw new Error('OPC UA 事件类型不能为空')
    if (!types.includes(type)) types.push(type)
  }
  return types
}

function statusText(status: { toString(): string } | undefined): string {
  return status?.toString() ?? 'OK'
}

/** 与 MQTT 事件订阅同一条诊断文案口径，只取消息本体。 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isGood(status: { value: number } | undefined): boolean {
  if (status === undefined) return true
  return status.value === StatusCodes.Good.value || statusText(status) === 'OK'
}

/**
 * 事件字段的 NodeId 必须保留命名空间和标识类型。
 *
 * 标量读值走 `neutralValue()`，它会把对象里的 `value` 拆出来；而 NodeId 恰好也带有
 * `value` 属性，直接复用会得到裸 `1234` 或 `AlarmA`。不同命名空间的相同裸值因此
 * 无法区分，条件实例、事件类型和来源节点都会失去身份。这里在共享标量归一之前，
 * 用协议对象的规范字符串形式交付完整 NodeId；`ExpandedNodeId` 继承 `NodeId`，
 * 同一条分支也会覆盖它。
 */
function eventFieldValue(input: unknown): unknown {
  if (input instanceof NodeId) return input.toString()
  if (input !== null && typeof input === 'object' && 'value' in input) {
    const value = (input as { readonly value?: unknown }).value
    if (value instanceof NodeId) return value.toString()
  }
  return neutralVariantValue(input)
}

/**
 * 事件选择子句：字段名按 `/` 拆成浏览路径，与冻结 Kotlin
 * `NodeSubscriptions.observeEvents()` 的 `field.split('/')` 对齐。
 *
 * 不能把原始字段字符串直接交给 `constructEventFilter()`：node-opcua 把 `.` 当作
 * 浏览路径分隔符，`Message/Text` 会被当成单个名为 `Message/Text` 的节点，服务端
 * 只回空值；Kotlin 等旧客户端配置的多级字段因此在 TS 侧静默失效。
 * `ConditionId` 沿用 node-opcua 的特殊语义（取条件实例的 NodeId），否则旧规则里
 * 常见的条件事件字段会从“可用”退化成“恒为 null”。
 */
function eventFilterOf(fields: readonly string[], eventTypes: readonly string[]): EventFilter {
  const selectClauses = fields.map((field) => {
    // `Message/` 这类尾斜杠在 Kotlin 会多出一段空名称，服务端只回
    // `BadBrowseNameInvalid`；保存期与建订前共用同一条分段判据。
    const segments = opcUaEventBrowsePath(field)
    if (segments === null) {
      return new SimpleAttributeOperand({
        typeDefinitionId: resolveNodeId('i=2782'),
        attributeId: AttributeIds.NodeId,
        browsePath: null,
      })
    }
    return new SimpleAttributeOperand({
      typeDefinitionId: resolveNodeId('i=2041'),
      attributeId: AttributeIds.Value,
      browsePath: segments.map((name) => new QualifiedName({ namespaceIndex: 0, name })),
    })
  })
  return new EventFilter({ selectClauses, whereClause: eventTypeWhereClauseOf(eventTypes) })
}

/** 多个类型按 OR 组合；单个类型保留为标准 OfType 子句。 */
function eventTypeWhereClauseOf(eventTypes: readonly string[]): ContentFilter {
  if (eventTypes.length === 0) return new ContentFilter({ elements: [] })
  const elements = eventTypes.map((type) => ofType(type))
  return makeContentFilter(elements.reduce((left, right) => or(left, right)))
}

/** 建项结果必须为 Good；Bad 时 node-opcua 已发出 err 并移除监听器，不能报告成功。 */
function assertMonitoredStatus(status: StatusCode | undefined, address: string, kind: string): void {
  if (status === undefined || status.isGood()) return
  const message = `OPC UA ${kind}监控项创建失败（${address}）：${status.toString()}`
  const name = (status as StatusCode & { readonly name?: unknown }).name
  if (kind === '事件' && typeof name === 'string' && PERMANENT_EVENT_STATUS.has(name)) {
    throw new DeviceEventConfigurationError(message)
  }
  throw new Error(message)
}

/**
 * 事件过滤器逐子句的结果。
 *
 * 建项整体 `statusCode` 为 Good 时，服务端仍可能在 `EventFilterResult` 里逐个
 * 标记选择子句无法解析（典型是字段名拼错）。此时监控项照样建立、事件照样推送，
 * 只有坏字段恒为 null；不能把这种情况报告成订阅成功。
 */
function assertEventFilterResult(
  filterResult: unknown,
  fields: readonly string[],
  eventTypes: readonly string[],
  address: string,
): void {
  if (filterResult === undefined || filterResult === null) return
  const selectClauseResults = (filterResult as { readonly selectClauseResults?: unknown }).selectClauseResults
  if (Array.isArray(selectClauseResults)) {
    const failures = selectClauseResults.flatMap((status, index) => {
      if (status === undefined || status === null || isGood(status as { value: number })) return []
      return [`${fields[index] ?? `#${index}`}=${statusText(status as { toString(): string })}`]
    })
    if (failures.length > 0) {
      throw new DeviceEventConfigurationError(`OPC UA 事件字段解析失败（${address}）：${failures.join('，')}`)
    }
  }
  if (eventTypes.length === 0) return
  const whereFailures = whereClauseFailures((filterResult as { readonly whereClauseResult?: unknown }).whereClauseResult)
  if (whereFailures.length > 0) {
    throw new DeviceEventConfigurationError(
      `OPC UA 事件类型筛选被拒绝（${address}，${eventTypes.join('，')}）：${whereFailures.join('，')}`,
    )
  }
}

/** WhereClause 的元素码与操作数码都要看，类型 NodeId 未知可能只落在操作数码。 */
function whereClauseFailures(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return []
  const results = (value as { readonly elementResults?: unknown }).elementResults
  if (!Array.isArray(results)) return []
  return results.flatMap((element, index) => {
    if (element === null || typeof element !== 'object') return []
    const status = (element as { readonly statusCode?: unknown }).statusCode
    if (status !== undefined && status !== null && !isGood(status as { value: number })) {
      return [`#${index}=${statusText(status as { toString(): string })}`]
    }
    const operands = (element as { readonly operandStatusCodes?: unknown }).operandStatusCodes
    if (!Array.isArray(operands)) return []
    return operands.flatMap((operand, position) => {
      if (operand === undefined || operand === null || isGood(operand as { value: number })) return []
      return [`#${index}.${position}=${statusText(operand as { toString(): string })}`]
    })
  })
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

interface ValueListener {
  push(address: string, reading: DeviceReading): void
  end(error: Error): void
}

interface EventSubscriptions {
  cancel(): Promise<void>
  readonly closed: Promise<void>
  /** 会话关闭或 subscription 级失效时，管理器主动结束所有事件订阅。 */
  readonly closeAll?: () => void
}

export class OpcUaSubscriptionManager {
  private subscription: ClientSubscription | undefined
  private creatingSubscription: Promise<ClientSubscription> | undefined
  private disposed = false
  /** 远端终止或非 Good 状态后置位；本地对象即使还在也不能再被复用。 */
  private remoteFailed = false
  private readonly observed = new Map<string, ClientMonitoredItem>()
  private readonly observing = new Map<string, Promise<ClientMonitoredItem>>()
  private readonly cache = new Map<string, DeviceReading>()
  /** 事件订阅的终止广播器；项级 terminated 只结束对应订阅。 */
  private readonly eventSubscriptions = new Set<EventSubscriptions>()
  /** `watch` 的消费者。只由监控项变化叫醒，`put` 不碰。 */
  private readonly valueListeners = new Set<ValueListener>()

  constructor(private readonly session: ClientSession) {}

  /**
   * 订阅整体是否仍可用。
   *
   * `false` 包括本地关闭、subscription 已 terminated、以及收到非 Good 的
   * `status_changed`（典型是 BadTimeout 导致服务端删除订阅）。调用方看到 false
   * 后应关闭整个会话并重建：旧监控项已绑定在不存在的订阅上，单换 subscription
   * 无法恢复这些绑定。
   */
  isOperational(): boolean {
    return !this.disposed && !this.remoteFailed
  }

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
   *
   * 并发调用可能同时看到「地址尚未订阅」：in-flight Promise 按地址缓存在
   * `observing` 里，后到的调用复用同一次 monitor()，不会给同一地址建两个监控项。
   */
  async observe(addresses: readonly string[]): Promise<void> {
    const pending: Promise<ClientMonitoredItem>[] = []
    for (const address of addresses) {
      if (address.trim() === '') continue
      pending.push(this.observeOne(address))
    }
    await Promise.all(pending)
  }

  private async observeOne(address: string): Promise<ClientMonitoredItem> {
    const existing = this.observed.get(address)
    if (existing !== undefined) return existing
    const creating = this.observing.get(address)
    if (creating !== undefined) return await creating

    const creatingItem = this.createObservedItem(address)
    this.observing.set(address, creatingItem)
    try {
      return await creatingItem
    } finally {
      if (this.observing.get(address) === creatingItem) this.observing.delete(address)
    }
  }

  private async createObservedItem(address: string): Promise<ClientMonitoredItem> {
    const sub = await this.ensureSubscription()
    const item = await sub.monitor(
      { nodeId: resolveNodeId(address), attributeId: AttributeIds.Value },
      { samplingInterval: 0, queueSize: 1, discardOldest: true },
      TimestampsToReturn.Both,
    )
    try {
      assertMonitoredStatus(item.statusCode, address, '数据变化')
      if (!this.isOperational()) throw new Error('OPC UA 订阅已关闭')
    } catch (error) {
      // CreateMonitoredItems 已成功但管理器/会话在途中关闭：先终止新项，再报错，
      // 不能把它缓存到一个已经失效的会话上。
      await item.terminate().catch(() => undefined)
      throw error
    }
    item.on('changed', (dataValue: DataValue) => {
      this.publishValue(address, dataValueToReading(dataValue))
    })
    item.on('err', (message: string) => {
      this.publishValue(address, {
        value: null,
        rawValue: null,
        quality: 'BAD',
        error: `监控项错误：${message}`,
      })
    })
    // `err` 只说明这一帧读失败，监控项仍可能活着；`terminated` 才是服务端删项
    // 或本地主动终止。后者必须让会话失效，否则 `read()` 会一直命中最后一次缓存，
    // 现场表现为「数值冻结但连接诊断正常」。主动关闭时 `disposed` 已置位，
    // 这里不会再改变健康判据。
    item.on('terminated', () => {
      if (this.disposed) return
      this.markRemoteFailed()
    })
    this.observed.set(address, item)
    return item
  }

  /** 直读结果只回填缓存。不叫醒 `watch`，避免把轮询读当成变化推送。 */
  put(address: string, reading: DeviceReading): void {
    this.cache.set(address, reading)
  }

  /**
   * 监控项 `changed` / `err` 到达时产出。
   * `dispose` 让迭代结束。远端失效让迭代失败。
   */
  async *watch(addresses: readonly string[]): AsyncGenerator<{ address: string, reading: DeviceReading }> {
    const wanted = new Set<string>()
    for (const address of addresses) {
      const text = address.trim()
      if (text !== '') wanted.add(text)
    }
    const queue: { address: string, reading: DeviceReading }[] = []
    let notify: (() => void) | undefined
    let failure: Error | undefined
    const listener: ValueListener = {
      push: (address, reading) => {
        if (!wanted.has(address)) return
        queue.push({ address, reading })
        const current = notify
        notify = undefined
        current?.()
      },
      end: (error) => {
        failure = error
        const current = notify
        notify = undefined
        current?.()
      },
    }
    this.valueListeners.add(listener)
    try {
      await this.observe([...wanted])
      while (true) {
        const next = queue.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        if (failure !== undefined) {
          if (this.disposed) return
          throw failure
        }
        const gate = Promise.withResolvers<void>()
        notify = gate.resolve
        const late = queue.shift()
        if (late !== undefined || failure !== undefined) {
          notify = undefined
          gate.resolve()
          if (late !== undefined) queue.unshift(late)
          continue
        }
        await gate.promise
      }
    } finally {
      this.valueListeners.delete(listener)
      const current = notify
      notify = undefined
      current?.()
    }
  }

  /**
   * 订阅结构化事件，返回取消函数。取消只 terminate 本次监控项，不影响数据变化监控。
   * 字段按声明顺序映射：缺省时用 DEFAULT_EVENT_FIELDS。
   */
  async subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
  ): Promise<DeviceEventSubscriptionHandle> {
    const address = subscription.address
    if (address.trim() === '') throw new DeviceEventConfigurationError('OPC UA 事件订阅缺少事件源地址')
    let fields: string[]
    let eventTypes: string[]
    let filter: EventFilter
    let nodeId: NodeId
    try {
      fields = eventFieldsOf(subscription.fields)
      eventTypes = eventTypesOf(subscription.eventTypes)
      filter = eventFilterOf(fields, eventTypes)
      nodeId = resolveNodeId(address)
    } catch (error) {
      throw new DeviceEventConfigurationError(`OPC UA 事件订阅配置无效：${errorMessage(error)}`, { cause: error })
    }
    const sub = await this.ensureSubscription()
    const item = await sub.monitor(
      { nodeId, attributeId: AttributeIds.EventNotifier },
      { samplingInterval: 0, filter, queueSize: 100, discardOldest: true },
      TimestampsToReturn.Neither,
    )
    try {
      assertMonitoredStatus(item.statusCode, address, '事件')
      assertEventFilterResult(item.filterResult, fields, eventTypes, address)
      if (!this.isOperational()) throw new Error('OPC UA 订阅已关闭')
    } catch (error) {
      await item.terminate().catch(() => undefined)
      throw error
    }
    let cancelled = false
    item.on('changed', (eventFields: Variant[]) => {
      // 主动取消后、item.terminate() 落定前，服务端仍可能推来一帧。
      // 契约要求取消之后不再交付事件，因此这里先看 cancelled 再映射。
      if (cancelled) return
      const data: Record<string, unknown> = {}
      fields.forEach((field, index) => {
        data[field] = eventFieldValue(eventFields[index])
      })
      const sourceTimeMillis = sourceTimeOf(fields, eventFields)
      // 事件回调可能是同步函数、async 函数，也可能直接抛错；EventEmitter 不会等待
      // Promise。用 `then` 把调用本身也放进异步链，同步抛错和 rejected promise 都会
      // 落到同一个 catch，避免一次落库失败升级成进程级未处理异常。
      //
      // 回调失败就是这一帧没能成为事件，与 MQTT 的「事件回调失败」同一条诊断口径。
      // `onDiscard` 是旁路：它自己抛错也必须吞掉，否则诊断写入失败会反过来打断
      // 后续事件，违背 `DeviceEventSubscription` 的契约。
      void Promise.resolve()
        .then(() => {
          // 帧已经映射完、回调还没跑时取消也可能发生（这里隔着一次微任务）。
          // 契约要求取消后不再交付，因此进入回调前再核对一次。
          if (cancelled) return
          return onEvent({
            data,
            ...(sourceTimeMillis === undefined ? {} : { sourceTimeMillis }),
          })
        })
        .catch((error: unknown) => {
          try {
            subscription.onDiscard?.(`事件回调失败：${errorMessage(error)}`)
          } catch {
            // 诊断回调失败不能升级成未处理异常，也不能中断订阅。
          }
        })
    })
    // 监控项级远端终止必须让整个会话失效：node-opcua 在服务端删除监控项时只对
    // 这个 item 发 terminated，subscription 仍可能是 Good。只靠 subscription 级
    // 信号会让 worker 一直等一条不会再来事件的订阅。主动取消先置 `cancelled`，
    // 因此 terminate() 触发的同名事件不会把同会话的其它绑定一起判死。
    let finish!: () => void
    const closed = new Promise<void>((resolve) => {
      finish = resolve
    })
    const handle: EventSubscriptions = {
      cancel: async () => {
        if (cancelled) return
        cancelled = true
        this.eventSubscriptions.delete(handle)
        finish()
        // `closed` 只应在协议侧真正终止后落定：让句柄的调用方看到「已经不能
        // 再交付」。terminate() 失败也必须落定，否则取消路径会悬挂。
        await item.terminate().catch(() => undefined)
      },
      closed,
      closeAll: () => {
        if (cancelled) return
        cancelled = true
        this.eventSubscriptions.delete(handle)
        finish()
      },
    }
    this.eventSubscriptions.add(handle)
    item.on('terminated', () => {
      if (cancelled) return
      cancelled = true
      this.eventSubscriptions.delete(handle)
      finish()
      this.markRemoteFailed()
    })
    return handle
  }

  /** 会话关闭时调用：terminate 整个 subscription，连带所有监控项。 */
  async dispose(): Promise<void> {
    this.disposed = true
    this.endValueListeners(new Error('OPC UA 订阅已关闭'))
    for (const handle of [...this.eventSubscriptions]) handle.closeAll?.()
    const creating = this.creatingSubscription
    const sub = this.subscription
    this.creatingSubscription = undefined
    this.subscription = undefined
    this.observed.clear()
    this.observing.clear()
    this.cache.clear()
    if (sub !== undefined) await sub.terminate().catch(() => undefined)
    // 建订与关闭并发时，建出来的 subscription 也必须被终止，不能只丢掉引用。
    if (creating !== undefined) {
      await creating.then((pending) => pending.terminate()).catch(() => undefined)
    }
  }

  /**
   * 会话级唯一 subscription 的懒创建。
   *
   * `createSubscription2()` 是异步的，多个事件绑定会在同一 tick 并发进来。
   * 只检查 `this.subscription` 会让每次并发都建一条，管理器只保留最后一条，
   * 前面那些监控项就失去本地终止入口。这里缓存创建中的 Promise，所有调用者
   * 共用一次 CreateSubscription。
   */
  private async ensureSubscription(): Promise<ClientSubscription> {
    if (!this.isOperational()) throw new Error('OPC UA 订阅已关闭')
    if (this.subscription !== undefined) return this.subscription
    if (this.creatingSubscription !== undefined) {
      // 等待方可能在 dispose()/远端终止之后才恢复执行，必须重新检查状态。
      const pending = await this.creatingSubscription
      if (!this.isOperational()) throw new Error('OPC UA 订阅已关闭')
      return pending
    }

    const creating = this.session.createSubscription2({
      requestedPublishingInterval: PUBLISHING_INTERVAL_MS,
      requestedLifetimeCount: 240,
      requestedMaxKeepAliveCount: 12,
      maxNotificationsPerPublish: 100,
      publishingEnabled: true,
      priority: 10,
    })
    this.creatingSubscription = creating
    try {
      const sub = await creating
      if (!this.isOperational()) {
        // dispose() 已经拿走了创建中的 Promise，由它负责终止；这里只拒绝新监控项。
        throw new Error('OPC UA 订阅已关闭')
      }
      this.watchSubscription(sub)
      this.subscription = sub
      return sub
    } finally {
      if (this.creatingSubscription === creating) this.creatingSubscription = undefined
    }
  }

  /**
   * subscription 级健康监听。
   *
   * node-opcua 收到 BadTimeout 等状态变化时会先终止服务端订阅，再发
   * `status_changed`；`terminated` 随后也会到。两个信号都归一成 `remoteFailed`，
   * 让下一轮 worker 健康检查看到 `isConnected()` 为 false 并重建会话。
   *
   * 这里只标记状态，不自行 terminate：关闭顺序统一交给 `dispose()`，避免和
   * node-opcua 发布引擎的终止流程互相重入。
   */
  private watchSubscription(sub: ClientSubscription): void {
    sub.on('status_changed', (status: StatusCode) => {
      if (status.isGood()) return
      this.markRemoteFailed()
    })
    sub.on('terminated', () => {
      this.markRemoteFailed()
    })
  }

  /**
   * 订阅或任一监控项在本地关闭之外失效。
   *
   * 只置状态并清缓存，不自行 terminate：关闭顺序统一交给 `dispose()`，避免和
   * node-opcua 发布引擎的终止流程互相重入。
   */
  private publishValue(address: string, reading: DeviceReading): void {
    this.cache.set(address, reading)
    for (const listener of this.valueListeners) listener.push(address, reading)
  }

  private endValueListeners(error: Error): void {
    for (const listener of this.valueListeners) listener.end(error)
  }

  private markRemoteFailed(): void {
    this.remoteFailed = true
    this.cache.clear()
    if (!this.disposed) this.endValueListeners(new Error('OPC UA 远端订阅已失效'))
    // subscription 级失效会让所有监控项一起失去投递；通知每条事件订阅自行
    // 退避重建，而不是等采集 worker 的连接级健康检查碰巧发现。
    for (const handle of [...this.eventSubscriptions]) handle.closeAll?.()
  }
}

/** 从标准事件字段 `Time` 取协议时间；缺失或不是 Date 时留空，由落库侧保持 NULL。 */
function sourceTimeOf(fields: readonly string[], values: readonly Variant[]): number | undefined {
  const index = fields.indexOf('Time')
  if (index < 0) return undefined
  const value = values[index]?.value
  if (!(value instanceof Date)) return undefined
  const millis = value.getTime()
  return Number.isFinite(millis) ? millis : undefined
}
