import { describe, expect, test } from 'bun:test'
import { parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import type {
  DeviceClientRuntime,
  DeviceEvent,
  DeviceEventSubscription,
} from '@zjarlin/device-client-ts/backend'
import {
  DeviceEventConfigurationError,
  type DeviceEventSubscriptionHandle,
} from '@zjarlin/device-client-ts/shared/contract'
import type { AssemblyView, ConnectionConfiguration, EventBinding, ModelDocument, PropertyConfiguration } from '../../shared/assembly.ts'
import { CollectionWorker } from '../runtime/collection-worker.ts'
import type { AssemblyViewService } from '../service/assembly-view-service.ts'
import type { PlcRuntime } from '../runtime/plc-runtime.ts'
import type {
  ActiveAssembly,
  AppendObservedEventResult,
  CollectionCheckpoint,
  RuntimeTelemetryStore,
} from '../runtime/telemetry-store.ts'

/**
 * 采集 worker 的事件任务接线。
 *
 * 这里不碰真实 OPC UA：`DeviceClientRuntime` 用最小假实现替代，只回答 worker
 * 真正会问的四件事——支持不支持事件、建订阅、连接是否还在、关闭。断言落在
 * 「有没有为正确的连接建订阅」「回调有没有带 revision 视图交给 store」
 * 「abort 后取消函数有没有被调用」；条件事件则断言周期读取、工程换算、
 * 上升沿落库、失败重置与取消后不再读取，以及它**不**建协议订阅。
 *
 * `tickIntervalMs` 设为 0 是为了把运行期调度单独交给用例控制；worker 自己的
 * 1 秒 tick 间隔不应决定测试要不要 sleep。
 */

/** 与 worker 的活性检查周期一致；测试用它区分健康轮询与退避等待。 */
const EVENT_HEALTH_INTERVAL_MS = 1_000

const CONNECTION: ConnectionConfiguration = {
  id: 'c-opcua',
  name: 'opcua-main',
  protocolCode: 'opcua',
  driverId: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840',
  timeoutMillis: 1_000,
  intervalMillis: 1_000,
  enabled: true,
}

/** 一个可由用例放行/失败的异步闸门。 */
interface Deferred<T> {
  readonly promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface EventCall {
  readonly connection: ConnectionConfiguration
  readonly subscription: DeviceEventSubscription
  readonly listener: (event: DeviceEvent) => void | Promise<void>
  readonly signal: AbortSignal | undefined
  cancelled: number
  /** 模拟协议侧终止监控项；只结束这一条订阅，不改变连接级状态。 */
  readonly expire: () => void
}

interface StoredEvent {
  readonly view: Pick<AssemblyView, 'nodeId' | 'revision'>
  readonly key: string
  readonly source: string
  readonly sourceChannel?: string
  readonly data: unknown
  readonly sourceTimeMillis?: number | null
  /** 一次逻辑事件的稳定投递键；数据库重试必须复用。 */
  readonly deliveryKey: string
}

interface Reading {
  readonly value: unknown
  readonly rawValue: unknown
  readonly quality: string
  readonly sourceTimeMillis?: number
}

function active(tenantId: string = '7'): ActiveAssembly {
  return { nodeId: '10', deviceId: 'device-1', tenantId, revision: '12' }
}

function view(
  events: readonly EventBinding[],
  connections: readonly ConnectionConfiguration[] = [CONNECTION],
  property: PropertyConfiguration = {
    id: 'p1',
    key: 'pressure',
    connectionId: 'c-opcua',
    readAddress: 'ns=2;s=P',
    scale: 1,
    offset: 0,
    quadratic: 0,
  },
  models: readonly ModelDocument[] = [],
  modelId: string | null = null,
): AssemblyView {
  return {
    owner: { kind: 'DEVICE', id: 'device-1' },
    nodeId: '10',
    revision: '12',
    configuration: {
      expectedRevision: '12',
      enabled: true,
      modelId,
      productId: null,
      components: [],
      connectionId: null,
      connections,
      properties: [property],
      actions: [],
      events: [...events],
    },
    models: [...models],
    interactions: [],
  } as unknown as AssemblyView
}

function subscriptionEvent(key: string): EventBinding {
  return {
    key,
    connectionId: 'c-opcua',
    subscription: { address: 'ns=2;s=Events', fields: ['Message', 'Time'] },
    intervalMillis: 1_000,
  }
}

function typedSubscriptionEvent(key: string, eventTypes: string[]): EventBinding {
  return {
    ...subscriptionEvent(key),
    subscription: {
      ...subscriptionEvent(key).subscription!,
      eventTypes: [...eventTypes],
    },
  }
}

/** 一份只含单个事件 `data` schema 的本体模型文档。 */
function modelDocument(key: string, data: unknown): ModelDocument {
  return {
    id: 'model-1',
    key: 'meter',
    version: 1,
    title: '电表',
    document: JSON.stringify({ title: '电表', events: { [key]: { data } } }),
  }
}

function futureCheckpoint(): CollectionCheckpoint {
  return { connectionId: 'c-opcua', nextPollAt: Date.now() + 60_000, failures: 0 }
}

function conditionEvent(
  key: string,
  value: unknown,
  operator = 'GREATER',
): EventBinding {
  return {
    key,
    condition: { propertyKey: 'pressure', operator, value },
    intervalMillis: 10,
  }
}

interface Harness {
  readonly worker: CollectionWorker
  readonly storeCalls: StoredEvent[]
  readonly eventCalls: EventCall[]
  readonly closeAttempts: string[]
}

function harness(options: {
  readonly events: readonly EventBinding[]
  readonly supportsEvents?: boolean
  readonly appendAccepted?: boolean
  /** 逐次决定落库结果；抛出的错误模拟数据库瞬时失败。 */
  readonly appendResult?: (attempt: number) => boolean | Error
  readonly connections?: readonly ConnectionConfiguration[]
  /** 条件点位；默认为倍率 1、偏移 0 的 pressure。 */
  readonly property?: PropertyConfiguration
  /** 轮询任务的检查点；把 nextPollAt 推到未来可让条件任务独占读取序列。 */
  readonly checkpoint?: CollectionCheckpoint
  /**
   * 条件读取结果；按调用次序返回，用尽后重复最后一项。元素是 Error 时模拟
   * 协议读取异常，其余按读数返回。
   */
  readonly readings?: readonly (Reading | Error)[]
  /** 本体模型文档；事件 data schema 从这些文档的组合结果里取。 */
  readonly models?: readonly ModelDocument[]
  /** 本体模型 id；与 `models` 一起指定，模拟已配置物模型的设备。 */
  readonly modelId?: string | null
  /** 事件落库的闸门；给了就表示数据库调用已经进入、但尚未返回。 */
  readonly appendGate?: Deferred<boolean>
  /**
   * 第 n 次事件落库前先等待的闸门，放行后仍按正常路径提交。
   * 用于制造「前一条仍挂在数据库、后一条已到达」的顺序。
   */
  readonly appendWaitGates?: readonly Deferred<boolean>[]
  /** 每次进入 store 的事件落库时回调，用来断言排队是否真的串行。 */
  readonly onAppend?: (attempt: number, event: StoredEvent) => void
  /** 单绑定事件落库队列上限；缺省用生产常量。 */
  readonly eventQueueLimit?: number
  /** 记录采集任务传给装配视图的租户，证明运行时没有把它转回 JS number。 */
  readonly viewTenants?: Array<string | number | null>
  readonly activeAssembly?: ActiveAssembly
  /** 事件订阅建立后的连接状态；测试用它模拟服务端终止事件监控项。 */
  readonly isConnected?: () => boolean
  /** 轮询落库抛错；用于复现同一采集任务内其它分支未被取消的路径。 */
  readonly pollAppendError?: Error
  /** 协议读取永不落定，用于验证停机不会被阻塞的 readMany 拖住。 */
  readonly hangReads?: boolean
  /** 前 N 次协议 close 抛错，验证退休任务的下一次 dispose 重试。 */
  readonly closeFailures?: number
  /** 接管 worker 的睡眠计时，用可控时钟验证退避；只等待而不真正阻塞。 */
  readonly delay?: (millis: number, signal: AbortSignal) => Promise<void>
  /** 记录协议会话关闭来源与连接编号，验证自行结束的任务没有泄漏连接。 */
  readonly onClose?: (runtime: 'device' | 'plc', connectionId: string) => void
  /** 建订阅时直接抛错；用于区分永久配置错误与瞬时重试。 */
  readonly subscribeError?: Error
}): Harness & { readonly readCalls: { count: number }; readonly subscribeAttempts: () => number } {
  const storeCalls: StoredEvent[] = []
  const eventCalls: EventCall[] = []
  const closeAttempts: string[] = []
  let closeFailuresRemaining = options.closeFailures ?? 0
  let subscribeAttempts = 0
  const target = view(
    options.events,
    options.connections,
    options.property,
    options.models,
    options.modelId ?? null,
  )
  let appendAttempt = 0
  let readAttempt = 0
  const readCalls = { count: 0 }
  const store = {
    active: async () => [options.activeAssembly ?? active()],
    checkpoints: async () => options.checkpoint === undefined
      ? new Map()
      : new Map([[options.checkpoint.connectionId, options.checkpoint]]),
    append: async () => {
      if (options.pollAppendError !== undefined) throw options.pollAppendError
      return true
    },
    appendObservedEvent: async (current: Pick<AssemblyView, 'nodeId' | 'revision'>, event: StoredEvent) => {
      appendAttempt += 1
      options.onAppend?.(appendAttempt, event)
      const waitGate = options.appendWaitGates?.[appendAttempt - 1]
      if (waitGate !== undefined) await waitGate.promise
      if (options.appendGate !== undefined) return await options.appendGate.promise
      const result = options.appendResult?.(appendAttempt)
      if (result instanceof Error) throw result
      storeCalls.push({
        view: { nodeId: current.nodeId, revision: current.revision },
        key: event.key,
        source: event.source,
        ...(event.sourceChannel === undefined ? {} : { sourceChannel: event.sourceChannel }),
        data: event.data,
        ...(event.sourceTimeMillis === undefined ? {} : { sourceTimeMillis: event.sourceTimeMillis }),
        deliveryKey: event.deliveryKey,
      })
      const accepted = result ?? options.appendAccepted ?? true
      if (!accepted) return null
      return {
        eventId: String(10_000 + appendAttempt),
        nodeId: current.nodeId,
        deviceId: 'device-1',
        tenantId: '7',
        key: event.key,
        source: event.source,
        sourceTimeMillis: event.sourceTimeMillis ?? null,
        receivedAtMillis: Date.now(),
        data: event.data,
      } satisfies AppendObservedEventResult
    },
    flushHistory: () => [],
    appendHistory: async () => true,
  } as unknown as RuntimeTelemetryStore
  const views = {
    view: async (_kind: string, _id: string, tenantId: string | number | null) => {
      options.viewTenants?.push(tenantId)
      return target
    },
  } as unknown as AssemblyViewService
  const closeAndMaybeFail = async (runtime: 'device' | 'plc', connectionId: string): Promise<void> => {
    closeAttempts.push(`${runtime}:${connectionId}`)
    options.onClose?.(runtime, connectionId)
    if (closeFailuresRemaining > 0) {
      closeFailuresRemaining -= 1
      throw new Error(`${runtime} close failed`)
    }
  }
  const plc = {
    close: async (connectionId: string) => { await closeAndMaybeFail('plc', connectionId) },
  } as unknown as PlcRuntime
  const devices = {
    supports: (connection: ConnectionConfiguration) => connection.driverId === 'opcua',
    supportsEvents: () => options.supportsEvents ?? true,
    isConnected: () => options.isConnected?.() ?? true,
    readMany: async (_connection: ConnectionConfiguration, addresses: readonly string[]) => {
      readAttempt += 1
      // 轮询任务与条件任务共用读取接口；只统计条件任务的单点读取，
      // 否则测试检查点不会干扰断言，但 dispose 之后轮询永远不读会让计数失去意义。
      if (addresses.length === 1 && addresses[0] === 'ns=2;s=P') readCalls.count += 1
      if (options.hangReads === true) return await new Promise<never>(() => undefined)
      const reading = options.readings?.[Math.min(readAttempt - 1, (options.readings.length ?? 1) - 1)]
      if (reading instanceof Error) throw reading
      return addresses.map(() => reading ?? { value: 1, rawValue: 1, quality: 'OK' })
    },
    subscribeEvents: async (
      connection: ConnectionConfiguration,
      subscription: DeviceEventSubscription,
      listener: (event: DeviceEvent) => void | Promise<void>,
      signal?: AbortSignal,
    ): Promise<DeviceEventSubscriptionHandle> => {
      subscribeAttempts += 1
      if (options.subscribeError !== undefined) throw options.subscribeError
      let expire!: () => void
      const closed = new Promise<void>((resolve) => {
        expire = resolve
      })
      const call: EventCall = { connection, subscription, listener, signal, cancelled: 0, expire }
      eventCalls.push(call)
      let cancelled = false
      return {
        cancel: async () => {
          if (cancelled) return
          cancelled = true
          call.cancelled += 1
        },
        closed,
      }
    },
    close: async (connectionId: string) => { await closeAndMaybeFail('device', connectionId) },
  } as unknown as DeviceClientRuntime
  const worker = new CollectionWorker(views, store, plc, devices, {
    tickIntervalMs: 0,
    maxRetries: 1,
    ...(options.eventQueueLimit === undefined ? {} : { eventQueueLimit: options.eventQueueLimit }),
    ...(options.delay === undefined ? {} : { delay: options.delay }),
  })

  return { worker, storeCalls, eventCalls, readCalls, closeAttempts, subscribeAttempts: () => subscribeAttempts }
}

async function waitFor(condition: () => boolean, message: string, timeoutMillis = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMillis
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${message}`)
    await Bun.sleep(10)
  }
}

describe('CollectionWorker 事件订阅', () => {
  test('为 subscription 事件建订阅，回调落库并携带 revision 视图', async () => {
    const { worker, storeCalls, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    const call = eventCalls[0]!
    expect(call.connection.id).toBe('c-opcua')
    expect(call.subscription).toMatchObject({ address: 'ns=2;s=Events', fields: ['Message', 'Time'] })
    expect(typeof call.subscription.onDiscard).toBe('function')

    await call.listener({
      data: { Message: '过载', Time: 1_900_000_000_000 },
      sourceTimeMillis: 1_900_000_000_000,
      channel: 'plant/pump-1/alarm',
    })
    expect(storeCalls).toHaveLength(1)
    expect(storeCalls[0]).toMatchObject({
      view: { nodeId: '10', revision: '12' },
      key: 'alarm',
      source: 'opcua',
      sourceChannel: 'plant/pump-1/alarm',
      data: { Message: '过载', Time: 1_900_000_000_000 },
      sourceTimeMillis: 1_900_000_000_000,
      deliveryKey: expect.any(String),
    })

    await worker.dispose()
    expect(call.cancelled).toBe(1)
  })

  test('停机时正等待装配视图：取消先返回，迟到的视图不再启动采集或订阅', async () => {
    // 首次视图读取可能卡在数据库上。任务被 abort 后不能只靠各分支内部的
    // 信号检查收尾：`collect()` 仍会把迟到视图继续解析成连接与事件任务，
    // `dispose()` 也会一直等到它返回。取消必须在视图落定后立刻退出。
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const target = view([subscriptionEvent('alarm')])
    const store = {
      active: async () => [active()],
      checkpoints: async () => new Map(),
      flushHistory: () => [],
      appendHistory: async () => true,
    } as unknown as RuntimeTelemetryStore
    const views = {
      view: async () => {
        await gate
        return target
      },
    } as unknown as AssemblyViewService
    const plc = { close: async () => undefined } as unknown as PlcRuntime
    const eventCalls: EventCall[] = []
    const devices = {
      supports: () => true,
      supportsEvents: () => true,
      isConnected: () => true,
      subscribeEvents: async (
        connection: ConnectionConfiguration,
        subscription: DeviceEventSubscription,
        listener: (event: DeviceEvent) => void | Promise<void>,
        signal?: AbortSignal,
      ): Promise<DeviceEventSubscriptionHandle> => {
        const call: EventCall = {
          connection, subscription, listener, signal, cancelled: 0, expire: () => undefined,
        }
        eventCalls.push(call)
        return {
          cancel: async () => { call.cancelled += 1 },
          closed: new Promise<void>(() => undefined),
        }
      },
      close: async () => undefined,
    } as unknown as DeviceClientRuntime
    const worker = new CollectionWorker(views, store, plc, devices, { tickIntervalMs: 0 })
    await worker.tick()
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      const disposal = worker.dispose()
      await Bun.sleep(10)
      // 视图仍挂在数据库上，但取消不能因此一直等。这里只竞速一个布尔结果，
      // 超时分支本身不抛错，避免修复后迟到的计时器污染后续用例。
      const finishedBeforeRelease = await Promise.race([
        disposal.then(() => true),
        Bun.sleep(100).then(() => false),
      ])
      // 无论断言结果如何都先放行视图，保证 finally 清理时任务能真正结束。
      release()
      await disposal
      await Bun.sleep(10)
      expect(finishedBeforeRelease).toBe(true)
      expect(eventCalls).toHaveLength(0)
    } finally {
      console.warn = originalWarn
      release()
    }
  })

  test('存量事件既无可用订阅也无条件时告警，不阻塞整台设备采集', async () => {
    // 库里的 JSON 按原样展开，旧 JVM 数据可能带着 `subscription: null` 或数组。
    // 这些形状都不能建订阅；worker 应给出可定位的告警并继续采集，而不是在读
    // `.address` 时抛 TypeError，让整台设备在启动阶段退出。
    const legacyNull = {
      key: 'legacy-null',
      connectionId: 'c-opcua',
      subscription: null,
      intervalMillis: 1_000,
    } as unknown as EventBinding
    const legacyArray = {
      key: 'legacy-array',
      connectionId: 'c-opcua',
      subscription: [],
      intervalMillis: 1_000,
    } as unknown as EventBinding
    const { worker, eventCalls } = harness({
      events: [legacyNull, legacyArray],
      checkpoint: futureCheckpoint(),
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      await worker.tick()
      await waitFor(() => logged.length >= 2, '坏事件绑定告警')
      expect(eventCalls).toHaveLength(0)
      for (const key of ['legacy-null', 'legacy-array']) {
        expect(logged.some((args) => {
          const message = String(args[0])
          return message.includes(key) && message.includes('既没有原生订阅也没有触发条件')
        })).toBe(true)
      }
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('采集任务把 19 位租户以十进制文本交给装配视图', async () => {
    // `active()` 的租户来自 `CAST(tenant_id AS TEXT)`。若在运行时又转回 number，
    // 19 位编号会先舍入，视图按另一个租户查节点，采集任务仍会“正常”空转。
    const tenant = '2080523674778288136'
    const tenants: Array<string | number | null> = []
    const { worker } = harness({
      events: [],
      viewTenants: tenants,
      checkpoint: futureCheckpoint(),
      activeAssembly: active(tenant),
    })
    await worker.tick()
    await waitFor(() => tenants.length === 1, '采集视图读取')
    expect(tenants[0]).toBe(tenant)
    expect(typeof tenants[0]).toBe('string')
    await worker.dispose()
  })

  test('协议丢弃 MQTT 报文时按事件键与连接告警，同一原因每轮只报一次', async () => {
    const { worker, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')
    const discard = eventCalls[0]?.subscription.onDiscard
    expect(typeof discard).toBe('function')

    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      discard?.('事件报文不是 JSON 对象（主题 plant/alarm）')
      discard?.('事件报文不是 JSON 对象（主题 plant/alarm）')
      expect(logged).toHaveLength(1)
      const message = String(logged[0]?.[0])
      expect(message).toContain('alarm')
      expect(message).toContain('c-opcua')
      expect(message).toContain('不是 JSON 对象')
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('旧订阅取消后迟到的丢弃诊断不再告警', async () => {
    // 订阅句柄终止后 worker 会保留任务信号并重建订阅，此时只检查 signal 不够。
    // 旧协议回调可能晚到，诊断必须跟随旧订阅生命周期一起失效。
    const { worker, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '首次订阅建立')
    const oldCall = eventCalls[0]!

    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      oldCall.expire()
      await waitFor(() => eventCalls.length === 2, '旧订阅取消后重建', 5_000)
      expect(oldCall.cancelled).toBe(1)
      oldCall.subscription.onDiscard?.('旧订阅迟到的坏帧')
      expect(logged).toHaveLength(0)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('协议订阅收到采集任务的生命周期信号，dispose 时该信号已 abort', async () => {
    // 建订阶段可能挂很久（Broker 不可达 / 服务端无响应）。worker 的取消必须先
    // 通过 signal 传到协议层，而不是等协议自己超时。
    const { worker, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')
    const signal = eventCalls[0]?.signal
    expect(signal).toBeDefined()
    expect(signal?.aborted).toBe(false)
    await worker.dispose()
    expect(signal?.aborted).toBe(true)
    expect(eventCalls[0]?.cancelled).toBe(1)
  })

  test('同一事件源、同一字段列表的多个绑定共享一条协议订阅，各自落库', async () => {
    // OPC UA 每条 EventNotifier 监控都有独立的发布请求；同一任务里为每个绑定
    // 各建一条订阅，会把服务端默认事件队列打满并让内存增长。共享条件必须同时
    // 包含连接、事件源地址与字段顺序：只按地址合并且悄悄取并集，会让后一个
    // 绑定的 data schema 按错了字段集合作业。
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm'), subscriptionEvent('alarm-copy')],
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '同源绑定合并为一条订阅')
    const call = eventCalls[0]!
    expect(call.subscription).toMatchObject({ address: 'ns=2;s=Events', fields: ['Message', 'Time'] })
    expect(typeof call.subscription.onDiscard).toBe('function')

    await call.listener({ data: { Message: '两次触发', Time: 1 } })
    await waitFor(() => storeCalls.length === 2, '两个绑定各写一条事件')
    expect(storeCalls.map((entry) => entry.key).sort()).toEqual(['alarm', 'alarm-copy'])
    expect(storeCalls[0]?.data).toEqual({ Message: '两次触发', Time: 1 })
    await worker.dispose()
    expect(call.cancelled).toBe(1)
  })

  test('事件源相同但字段列表不同仍分别建订阅', async () => {
    // 字段选择决定 EventFilter 与回调 data 的形状。合并后只保留其中一份字段，
    // 另一个绑定的物模型 schema 会把合法事件当缺字段丢掉。字段顺序也参与身份，
    // 因为回调按声明顺序映射字段。
    const other: EventBinding = {
      key: 'alarm-other-fields',
      connectionId: 'c-opcua',
      subscription: { address: 'ns=2;s=Events', fields: ['Message', 'Severity'] },
      intervalMillis: 1_000,
    }
    const { worker, eventCalls } = harness({
      events: [subscriptionEvent('alarm'), other],
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 2, '字段不同分别建订阅')
    expect(eventCalls.map((call) => call.subscription.fields)).toEqual([
      ['Message', 'Time'],
      ['Message', 'Severity'],
    ])
    await worker.dispose()
    expect(eventCalls.every((call) => call.cancelled === 1)).toBe(true)
  })

  test('事件类型参与订阅身份并原样交给协议层', async () => {
    // 同一事件源、同一字段但类型不同，必须使用各自的 OfType 过滤。若只按地址与
    // 字段合并，两条绑定都会收到全部类型，物模型 schema 之外的坏事件反而增加。
    const { worker, eventCalls } = harness({
      events: [
        typedSubscriptionEvent('alarm', ['ns=2;s=Alarm']),
        typedSubscriptionEvent('maintenance', ['ns=2;s=Maintenance']),
        typedSubscriptionEvent('alarm-copy', ['ns=2;s=Alarm']),
      ],
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 2, '事件类型不同分别建订阅')
    expect(eventCalls.map((call) => call.subscription.eventTypes)).toEqual([
      ['ns=2;s=Alarm'],
      ['ns=2;s=Maintenance'],
    ])
    await worker.dispose()
    expect(eventCalls.every((call) => call.cancelled === 1)).toBe(true)
  })

  test('共享订阅的队列超限时整组退避重建，恢复后两个绑定都继续接收', async () => {
    // 共享订阅下，一个绑定的队列满不能永久停掉该绑定；只丢那一条又违背
    // 「不静默丢事件」。整组取消后按既有退避重建，两个绑定同时恢复。
    //
    // 重建必须等旧订阅已接住的写入全部提交：新订阅可能立刻收到新事件，若旧
    // 写入仍挂在数据库上，同一绑定就会在新订阅的回调里看到错误的排队计数。
    const first = deferred<boolean>()
    const second = deferred<boolean>()
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm'), subscriptionEvent('alarm-copy')],
      appendWaitGates: [first, second],
      eventQueueLimit: 2,
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '共享订阅建立')

      const writes = [
        eventCalls[0]!.listener({ data: { Message: 'first' } }),
        eventCalls[0]!.listener({ data: { Message: 'second' } }),
        eventCalls[0]!.listener({ data: { Message: 'third' } }),
      ]
      await waitFor(() => eventCalls[0]!.cancelled === 1, '队列超限后取消旧订阅')
      // 旧写入仍挂着时，旧回调再次到达不能再接；它们属于被截断的旧订阅。
      await eventCalls[0]!.listener({ data: { Message: 'after-expire' } })
      first.resolve(true)
      second.resolve(true)
      await Promise.all(writes)
      // 上限 2：前两条已获准排队，第三条被拒绝；每个绑定各写两条。
      expect(storeCalls.map((entry) => entry.data)).toEqual([
        { Message: 'first' },
        { Message: 'first' },
        { Message: 'second' },
        { Message: 'second' },
      ])
      await waitFor(() => eventCalls.length === 2, '退避后重建共享订阅', 5_000)
      expect(eventCalls[1]?.cancelled).toBe(0)
      await eventCalls[1]!.listener({ data: { Message: 'after-rebuild' } })
      await waitFor(() => storeCalls.length === 6, '重建后两个绑定都接收')
      expect(storeCalls.slice(4).map((entry) => entry.data)).toEqual([
        { Message: 'after-rebuild' },
        { Message: 'after-rebuild' },
      ])
      await worker.dispose()
    } finally {
      console.warn = originalWarn
    }
  })

  test('订阅句柄终止后，旧回调在重建前也不会再落库', async () => {
    // 协议取消返回与回调投递不是原子步骤。旧订阅已因句柄终止退出时，worker
    // 会等待在途写入再退避重建；这段窗口里若旧回调仍被接住，就会让旧装配多写
    // 一条事件，甚至在下一轮订阅建立后混进来。离开本轮时必须先封住回调口。
    const gate = deferred<boolean>()
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendWaitGates: [gate],
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')
    const call = eventCalls[0]!
    const first = call.listener({ data: { Message: 'first' } })
    call.expire()
    await waitFor(() => call.cancelled === 1, '旧订阅取消')
    // 取消已返回、在途写入尚未提交：这个迟到回调必须直接丢弃。
    const late = call.listener({ data: { Message: 'late' } })
    gate.resolve(true)
    await first
    await late
    expect(storeCalls.map((entry) => entry.data)).toEqual([{ Message: 'first' }])
    await worker.dispose()
  })

  test('共享订阅的一条绑定守卫拒绝时，另一条绑定继续落库', async () => {
    // revision 守卫的拒绝只对一条绑定适用：同一任务里两个绑定使用同一视图，
    // 正常情况下都会拒绝；这里让第一次返回 false、后续成功，证明结束订阅的
    // 决定来自所有绑定都拒绝，而不是任一条拒绝就掐掉共享句柄。
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm'), subscriptionEvent('alarm-copy')],
      appendResult: (attempt) => attempt !== 1,
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '共享订阅建立')
    await eventCalls[0]!.listener({ data: { Message: '守卫' } })
    await waitFor(() => storeCalls.length === 2, '两条绑定各尝试一次')
    // 夹具在守卫返回前就记录了尝试；一个绑定拿到 null 只把整组标记为 stale。
    // 另一条的写入已经接住并提交，不会被中途丢弃；之后整组订阅退出，不再重建。
    expect(storeCalls.map((entry) => entry.key).sort()).toEqual(['alarm', 'alarm-copy'])
    await waitFor(() => eventCalls[0]!.cancelled === 1, '守卫拒绝后结束共享订阅', 5_000)
    await worker.dispose()
  })

  test('dispose 会取消所有事件订阅，并等待任务退出', async () => {
    const { worker, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await worker.dispose()
    expect(eventCalls[0]?.cancelled).toBe(1)
  })

  test('远端事件监控项失效后取消旧订阅并重建，dispose 再取消新订阅', async () => {
    // OPC UA 服务重启等情况下，会话会因事件监控项终止而失效。监控项绑定在旧
    // 会话上，worker 必须发现断连、取消旧句柄并重新建订，不能只等一个永远不会
    // 再回调的订阅。健康检查周期 1 秒，首次重建另经 2 秒指数退避。
    let connected = true
    const { worker, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      isConnected: () => connected,
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '首次订阅建立')

    connected = false
    await waitFor(() => eventCalls[0]?.cancelled === 1, '失效订阅被取消', 5_000)
    // 服务端恢复后，重建出来的订阅必须继续存活；否则测试会把“建好即取消”
    // 误当成恢复成功。
    connected = true
    await waitFor(() => eventCalls.length === 2, '远端订阅恢复后重建', 5_000)
    expect(eventCalls[1]?.cancelled).toBe(0)
    expect(eventCalls[1]?.subscription).toMatchObject({
      address: eventCalls[0]!.subscription.address,
      fields: eventCalls[0]!.subscription.fields,
    })

    await worker.dispose()
    expect(eventCalls[1]?.cancelled).toBe(1)
  })

  test('订阅句柄立即终止时保持指数退避，不把连续故障压成固定两秒', async () => {
    // 协议返回一个已经终止的句柄，等价于 CreateMonitoredItems 刚成功就被服务端
    // 删除。旧实现先清零失败计数、再检查 `closed`，于是每轮都从第一次退避开始；
    // 这里只替换 worker 的等待函数，证明第二、三次重建分别等到 4 秒和 8 秒边界。
    const waits: Array<{ readonly millis: number; readonly resume: () => void }> = []
    const starts: number[] = []
    let elapsed = 0
    let releaseHealth!: () => void
    const healthGate = new Promise<void>((resolve) => { releaseHealth = resolve })
    const target = view([subscriptionEvent('alarm')], [{
      ...CONNECTION,
      intervalMillis: 60_000,
    }])
    const store = {
      active: async () => [active()],
      checkpoints: async () => new Map(),
      append: async () => true,
      flushHistory: () => [],
      appendHistory: async () => true,
    } as unknown as RuntimeTelemetryStore
    const views = { view: async () => target } as unknown as AssemblyViewService
    const plc = { close: async () => undefined } as unknown as PlcRuntime
    const devices = {
      supports: () => true,
      supportsEvents: () => true,
      isConnected: () => true,
      readMany: async () => [{
        value: 1,
        rawValue: 1,
        quality: 'OK',
      }],
      subscribeEvents: async () => {
        starts.push(elapsed)
        return { cancel: async () => undefined, closed: Promise.resolve() }
      },
      close: async () => undefined,
    } as unknown as DeviceClientRuntime
    const worker = new CollectionWorker(views, store, plc, devices, {
      tickIntervalMs: 0,
      delay: async (millis, signal) => {
        // 健康轮询按明确放行结束；退避等待只有在用例推进时才结束。
        if (millis === EVENT_HEALTH_INTERVAL_MS) {
          await Promise.race([
            healthGate,
            new Promise<void>((resolve) => {
              signal.addEventListener('abort', () => resolve(), { once: true })
            }),
          ])
          return
        }
        await new Promise<void>((resolve) => {
          let settled = false
          const finish = (): void => {
            if (settled) return
            settled = true
            signal.removeEventListener('abort', finish)
            resolve()
          }
          waits.push({ millis, resume: () => {
            elapsed += millis
            finish()
          } })
          signal.addEventListener('abort', finish, { once: true })
        })
      },
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      void worker.tick()
      await waitFor(() => starts.length === 1, '首次订阅建立', 200)
      // 放行健康检查，让它发现句柄已关闭；随后才进入退避等待。
      releaseHealth()
      // 首轮退避 2 秒；第二轮必须累加到 4 秒，而不是再次等待 2 秒。
      await waitFor(() => waits.length >= 1, '第一次退避排队')
      waits[0]!.resume()
      await waitFor(() => starts.length === 2, '第二次订阅建立')
      await waitFor(() => waits.length >= 2, '第二次退避排队')
      waits[1]!.resume()
      await waitFor(() => starts.length === 3, '第三次订阅建立')
      expect(starts.slice(0, 3)).toEqual([0, 2_000, 6_000])
      expect(waits.slice(0, 2).map((wait) => wait.millis)).toEqual([2_000, 4_000])
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('订阅句柄终止后即使连接已重建为健康也重建事件订阅', async () => {
    // 点位轮询可能先发现旧会话失效并重建连接，随后事件任务看到的连接级状态
    // 已经是健康的新会话；旧事件监控项却仍绑在已终止的旧订阅上。worker 必须
    // 以订阅句柄自身的 `closed` 为准，不能只靠 `isConnected()`。
    let connected = true
    const { worker, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      isConnected: () => connected,
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '首次订阅建立')

    // 模拟其它任务重建连接：连接级状态保持健康，只有旧订阅失效。
    eventCalls[0]!.expire()
    await waitFor(() => eventCalls.length === 2, '订阅终止后重建', 5_000)
    expect(eventCalls[0]?.cancelled).toBe(1)
    expect(eventCalls[1]?.cancelled).toBe(0)

    await worker.dispose()
    expect(eventCalls[1]?.cancelled).toBe(1)
  })

  test('条件触发事件读取点位并在上升沿落库，不建协议订阅', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, storeCalls, eventCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      property: {
        id: 'p1',
        key: 'pressure',
        connectionId: 'c-opcua',
        readAddress: 'ns=2;s=P',
        scale: 2,
        offset: 1,
        quadratic: 0,
      },
      readings: [
        { value: 4, rawValue: 4, quality: 'OK', sourceTimeMillis: 1_900_000_000_000 },
        { value: 10, rawValue: 10, quality: 'OK', sourceTimeMillis: 1_900_000_000_100 },
      ],
    })
    await worker.tick()
    await waitFor(() => storeCalls.length === 1, '条件事件落库')
    expect(eventCalls).toHaveLength(0)
    expect(storeCalls).toHaveLength(1)
    expect(storeCalls[0]).toMatchObject({
      view: { nodeId: '10', revision: '12' },
      key: 'high-pressure',
      source: 'POLLING',
      data: 21,
      sourceTimeMillis: 1_900_000_000_100,
      deliveryKey: expect.any(String),
    })
    await worker.dispose()
  })

  test('条件持续满足只触发一次，质量失败重置后再出现上升沿才再次触发', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, storeCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      readings: [
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
        { value: 40, rawValue: 40, quality: 'OK' },
        { value: null, rawValue: null, quality: 'TIMEOUT' },
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
      ],
    })
    await worker.tick()
    await waitFor(() => storeCalls.length === 2, '质量失败后的上升沿')
    expect(storeCalls[1]?.data).toBe(30)
    await worker.dispose()
  })

  test('条件事件落库守卫返回 false 后任务结束', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, storeCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      readings: [
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
      ],
      appendAccepted: false,
    })
    await worker.tick()
    await waitFor(() => storeCalls.length === 1, '首次触发被守卫拒绝')
    await Bun.sleep(120)
    expect(storeCalls).toHaveLength(1)
    await worker.dispose()
  })

  test('比较条件非法时停止该绑定并告警，不无限重试', async () => {
    const condition = conditionEvent('bad-condition', 20)
    const { worker, readCalls, storeCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      property: {
        id: 'p1',
        key: 'pressure',
        connectionId: 'c-opcua',
        readAddress: 'ns=2;s=P',
        scale: 1,
        offset: 0,
        quadratic: 0,
      },
      readings: [{ value: 'RUN', rawValue: 'RUN', quality: 'OK' }],
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      logged.push(args)
    }
    try {
      await worker.tick()
      await waitFor(
        () => logged.some((args) => String(args[0]).includes('比较条件不合法')),
        '非法条件告警',
      )
      const count = readCalls.count
      await Bun.sleep(80)
      expect(readCalls.count).toBe(count)
      expect(storeCalls).toHaveLength(0)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('dispose 取消条件事件任务并等待退出', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, readCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      readings: [{ value: 10, rawValue: 10, quality: 'OK' }],
    })
    await worker.tick()
    await waitFor(() => readCalls.count > 0, '条件事件开始读取')
    await worker.dispose()
    const count = readCalls.count
    await Bun.sleep(50)
    expect(readCalls.count).toBe(count)
  })

  test('条件事件读取失败后按退避重试，不影响订阅型事件', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, storeCalls, eventCalls } = harness({
      events: [condition, subscriptionEvent('alarm')],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      readings: [
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 10, rawValue: 10, quality: 'OK' },
        new Error('socket closed'),
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
      ],
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      await worker.tick()
      await waitFor(() => storeCalls.length === 1, '条件事件恢复后触发', 3_500)
      expect(eventCalls).toHaveLength(1)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('长观察周期失败后等待完整周期，不被一分钟退避上限截短', async () => {
    const fiveMinutes = 5 * 60_000
    const waits: number[] = []
    const condition = conditionEvent('high-pressure', 20)
    condition.intervalMillis = fiveMinutes
    const { worker } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: fiveMinutes }],
      checkpoint: futureCheckpoint(),
      readings: [new Error('socket closed')],
      delay: async (millis, signal) => {
        waits.push(millis)
        if (signal.aborted) throw new DOMException('已取消', 'AbortError')
        await Bun.sleep(1)
      },
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      await worker.tick()
      await waitFor(() => waits.some((millis) => millis >= fiveMinutes), '条件读取失败并进入完整周期退避')
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('采集任务自行失败后 dispose 仍关闭设备与 PLC 会话', async () => {
    const closed: string[] = []
    const { worker } = harness({
      events: [],
      pollAppendError: new Error('数据库暂时不可用'),
      onClose: (runtime, connectionId) => closed.push(`${runtime}:${connectionId}`),
    })
    try {
      await worker.tick()
      // 让落库异常走完 collect → finally → 退休集合的现实路径。
      await Bun.sleep(50)
      await worker.dispose()
      expect(closed).toEqual(['device:c-opcua', 'plc:c-opcua'])
    } finally {
      await worker.dispose()
    }
  })

  test('退休任务连接关闭瞬时失败后，下一次 dispose 继续重试', async () => {
    const { worker, readCalls, closeAttempts } = harness({ events: [], closeFailures: 1 })
    await worker.tick()
    await waitFor(() => readCalls.count === 1, '轮询读取进入协议')

    await worker.dispose()
    expect(closeAttempts).toEqual(['device:c-opcua', 'plc:c-opcua'])
    await worker.dispose()
    expect(closeAttempts).toEqual([
      'device:c-opcua', 'plc:c-opcua',
      'device:c-opcua', 'plc:c-opcua',
    ])
  })

  test('协议读取永不落定时 dispose 仍有界返回，迟到结果不再落库', async () => {
    const { worker, readCalls } = harness({ events: [], hangReads: true })
    await worker.tick()
    await waitFor(() => readCalls.count === 1, '轮询读取进入协议')
    const outcome = await Promise.race([
      worker.dispose().then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])
    expect(outcome).toBe('done')
  })

  test('原生订阅地址为空时跳过该绑定，不建订阅也不重试', async () => {
    // 历史数据可能存着空地址；协议层一定拒绝，worker 不能为此按指数退避无限重建。
    const empty = subscriptionEvent('alarm')
    empty.subscription = { address: '   ', fields: [] }
    const { worker, eventCalls } = harness({ events: [empty] })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      logged.push(args)
    }
    try {
      await worker.tick()
      await Bun.sleep(80)
      expect(eventCalls).toHaveLength(0)
      expect(logged.some((args) => String(args[0]).includes('原生订阅地址为空'))).toBe(true)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('协议不支持原生事件时不建订阅', async () => {
    const mqttConnection: ConnectionConfiguration = {
      ...CONNECTION,
      id: 'c-mqtt',
      name: 'mqtt-main',
      driverId: 'mqtt',
      protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }
    const event = { ...subscriptionEvent('alarm'), connectionId: 'c-mqtt' }
    const { worker, eventCalls } = harness({
      events: [event],
      connections: [mqttConnection],
      supportsEvents: false,
    })
    await worker.tick()
    await Bun.sleep(50)
    expect(eventCalls).toHaveLength(0)
    await worker.dispose()
  })

  test('永久配置错误只建订一次，停止该事件绑定并等待装配改版', async () => {
    const { worker, subscribeAttempts } = harness({
      events: [subscriptionEvent('alarm')],
      subscribeError: new DeviceEventConfigurationError('OPC UA 事件源不存在'),
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      await worker.tick()
      await Bun.sleep(120)
      expect(subscribeAttempts()).toBe(1)
      expect(logged.filter((args) => String(args[0]).includes('订阅事件 alarm 失败'))).toHaveLength(1)
      expect(logged.some((args) => String(args[0]).includes('永久配置错误'))).toBe(true)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('落库返回 false（revision 守卫拒绝）后订阅自行结束', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendAccepted: false,
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { Message: '旧装配事件' } })
    await waitFor(() => eventCalls[0]!.cancelled === 1, '守卫拒绝后取消订阅')
    expect(storeCalls).toHaveLength(1)
    await worker.dispose()
  })

  test('同一事件绑定内的回调按到达顺序串行落库，后一条等前一条提交', async () => {
    // OPC UA 的 EventEmitter 不等待异步回调：连续两条事件会在同一 tick 进入
    // worker。若 worker 直接并行写库，慢数据库下不仅没有背压，落库顺序也会
    // 由事务完成先后决定，而不是事件到达顺序。串行队列必须让第二条等到第一条
    // resolve 之后才进入 store。
    const first = deferred<boolean>()
    const second = deferred<boolean>()
    const entered: string[] = []
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendWaitGates: [first, second],
      onAppend: (_attempt, event) => { entered.push(String((event.data as { Message: string }).Message)) },
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    // 两条回调都在第一条落库完成前投递，模拟协议突发。
    const one = eventCalls[0]!.listener({ data: { Message: 'first' } })
    const two = eventCalls[0]!.listener({ data: { Message: 'second' } })
    await Bun.sleep(20)
    expect(storeCalls.map((entry) => entry.data)).toEqual([])
    expect(entered).toEqual(['first'])

    first.resolve(true)
    await one
    await waitFor(() => storeCalls.length === 1, '第一条提交')
    expect(storeCalls[0]?.data).toEqual({ Message: 'first' })
    expect(storeCalls.map((entry) => entry.data)).toEqual([{ Message: 'first' }])

    second.resolve(true)
    await two
    await waitFor(() => storeCalls.length === 2, '第二条提交')
    expect(storeCalls.map((entry) => entry.data)).toEqual([
      { Message: 'first' },
      { Message: 'second' },
    ])
    expect(entered).toEqual(['first', 'second'])
    await worker.dispose()
  })

  test('dispose 等待已经开始的落库，返回后不会再晚到一条事件', async () => {
    // 取消与回调不是原子的：一条事件可能已经通过 abort 检查、正卡在数据库调用里。
    // 修前 worker 收尾不等这个写入，dispose 先返回、写入后完成，旧装配在停止后
    // 仍会多出一条事件；规则/告警可能在停机之后被它触发。
    const gate = deferred<boolean>()
    const entered = deferred<void>()
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendGate: gate,
      onAppend: () => { entered.resolve() },
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    const writing = eventCalls[0]!.listener({ data: { Message: '停机中的事件' } })
    // 串行队列会把这次写入推迟到微任务；先确认它真的进入数据库，再模拟停机。
    await entered.promise
    let disposed = false
    const disposal = worker.dispose().then(() => {
      disposed = true
    })
    // 给取消与任务收尾一点时间：写入还挂在数据库上，dispose 不能先返回。
    await Bun.sleep(50)
    expect(disposed).toBe(false)

    gate.resolve(true)
    await writing
    await disposal
    expect(disposed).toBe(true)

    // 取消后新到的回调不再进入写库路径。
    const late = Promise.resolve(eventCalls[0]!.listener({ data: { Message: '停机之后' } }))
    expect(await Promise.race([
      late.then(() => 'callback' as const),
      Bun.sleep(100).then(() => 'timeout' as const),
    ])).toBe('callback')
    expect(storeCalls).toHaveLength(0)
  })

  test('单绑定排队超过上限时结束旧订阅，不让慢数据库把内存队列撑成无界', async () => {
    // 协议回调不受 worker 控制。如果数据库长期卡住、事件持续到达，串行队列会
    // 无限增长。超限后不能静默丢事件，也不能继续堆；结束这条绑定，走现有退避
    // 重建路径，让故障在订阅重建与日志里可见。
    const first = deferred<boolean>()
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendWaitGates: [first],
      eventQueueLimit: 2,
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '订阅建立')

      const writes = [
        eventCalls[0]!.listener({ data: { Message: 'first' } }),
        eventCalls[0]!.listener({ data: { Message: 'second' } }),
        eventCalls[0]!.listener({ data: { Message: 'third' } }),
      ]
      await waitFor(() => eventCalls[0]!.cancelled === 1, '超限后取消旧订阅')
      expect(logged.some((args) => String(args[0]).includes('排队超过上限'))).toBe(true)
      first.resolve(true)
      await Promise.all(writes)
      // 上限 2：first 与 second 已获准排队，third 被拒绝且未进入存储层。
      expect(storeCalls.map((entry) => entry.data)).toEqual([
        { Message: 'first' },
        { Message: 'second' },
      ])
      await worker.dispose()
    } finally {
      console.warn = originalWarn
    }
  })

  test('取消时已排队但尚未开始的事件不会在停机之后落库', async () => {
    // 串行队列让第二条等待第一条；若停机发生在第一条仍未提交时，第二条已经
    // 通过回调同步阶段，但还没有进入数据库。取消后它必须在队列轮到自己时看到
    // `signal.aborted` 并直接返回，不能等停机返回后又写一条旧装配事件。
    const first = deferred<boolean>()
    const entered: string[] = []
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendWaitGates: [first],
      onAppend: (_attempt, event) => { entered.push(String((event.data as { Message: string }).Message)) },
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    const one = eventCalls[0]!.listener({ data: { Message: 'first' } })
    const two = eventCalls[0]!.listener({ data: { Message: 'queued-after-abort' } })
    await waitFor(() => entered.length === 1, '第一条进入数据库')
    const disposal = worker.dispose()
    first.resolve(true)
    await one
    await disposal
    await two
    expect(storeCalls.map((entry) => entry.data)).toEqual([{ Message: 'first' }])
    expect(entered).toEqual(['first'])
  })

  test('任务取消后迟到的协议回调不再落库', async () => {
    // 取消返回后，协议层可能还会把一条已排队的事件交给旧回调；任务已经停止，
    // 就不能再往旧装配里写。这里在 dispose 之后手动调用回调来钉住守卫。
    const { worker, storeCalls, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')
    const call = eventCalls[0]!
    await worker.dispose()
    expect(call.signal?.aborted).toBe(true)
    await call.listener({ data: { Message: '取消后的迟到事件' } })
    expect(storeCalls).toHaveLength(0)
  })

  test('事件落库一次瞬时失败后重试成功，重试复用同一投递键', async () => {
    const deliveries: string[] = []
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendResult: (attempt) => attempt === 1 ? new Error('database is locked') : true,
      onAppend: (_attempt, event) => { deliveries.push(event.deliveryKey) },
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { Message: '重试' } })
    await waitFor(() => storeCalls.length === 1, '重试后落库')

    // 第一次没走到夹具的 storeCalls，只有第二次成功；两次 entered store 的键相同。
    expect(deliveries).toHaveLength(2)
    expect(deliveries[0]).toBe(deliveries[1])
    expect(storeCalls).toHaveLength(1)
    expect(storeCalls[0]?.deliveryKey).toBe(deliveries[0]!)
    expect(eventCalls[0]?.cancelled).toBe(0)
    await worker.dispose()
  })

  test('两条独立协议帧使用不同投递键，即使载荷完全相同', async () => {
    const { worker, storeCalls, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { Message: '同载荷' } })
    await eventCalls[0]!.listener({ data: { Message: '同载荷' } })
    await waitFor(() => storeCalls.length === 2, '两帧各自落库')

    expect(storeCalls[0]?.deliveryKey).not.toBe(storeCalls[1]?.deliveryKey)
    await worker.dispose()
  })

  test('订阅事件符合物模型 data schema 时正常落库', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      models: [modelDocument('alarm', { type: 'object', required: ['Message'], properties: { Message: { type: 'string' } } })],
      modelId: 'model-1',
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { Message: '过载' }, sourceTimeMillis: 1_900_000_000_000 })
    expect(storeCalls).toHaveLength(1)
    expect(storeCalls[0]).toMatchObject({
      view: { nodeId: '10', revision: '12' },
      key: 'alarm',
      source: 'opcua',
      data: { Message: '过载' },
      sourceTimeMillis: 1_900_000_000_000,
      deliveryKey: expect.any(String),
    })
    await worker.dispose()
  })

  test('订阅事件不符合 schema 时丢弃并告警，后续合法事件仍落库', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      models: [modelDocument('alarm', { type: 'object', required: ['Message'], properties: { Message: { type: 'string' } } })],
      modelId: 'model-1',
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      logged.push(args)
    }
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '订阅建立')

      await eventCalls[0]!.listener({ data: { Message: 42 } })
      expect(storeCalls).toHaveLength(0)
      expect(logged.some((args) => String(args[0]).includes('事件 alarm 未写入')
        && String(args[0]).includes('/Message'))).toBe(true)
      // 坏事件没有终止订阅，随后一条合法事件照常落库。
      await eventCalls[0]!.listener({ data: { Message: '恢复' } })
      expect(storeCalls).toHaveLength(1)
      expect(storeCalls[0]?.data).toEqual({ Message: '恢复' })
      expect(eventCalls[0]?.cancelled).toBe(0)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('MQTT 风格不安全整数越界时不落库，精确原文边界内仍落库', async () => {
    const schema = '{"type":"object","properties":{"messageId":{"type":"integer","maximum":9223372036854775806}}}'
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('cursor')],
      models: [{
        id: 'model-1',
        key: 'broker',
        version: 1,
        title: 'Broker',
        // 用与物模型保存相同的 JSON 文本构造：`schema` 在文档里的 `data` 槽位保留 19 位原文，
        // worker 组合能力时再按保真解析取回。
        document: `{"title":"Broker","events":{"cursor":{"data":${schema}}}}`,
      }],
      modelId: 'model-1',
    })
    const originalWarn = console.warn
    const logged: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      logged.push(args)
    }
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '订阅建立')

      // MQTT 入站服务用 parseJsonPreservingIntegers() 保留 19 位整数原文；这里复用同一种
      // 载荷形状，证明 schema 校验在 worker 边界真正拦截，而不是只测孤立函数。
      const tooLarge = parseJsonPreservingIntegers('{"messageId":9223372036854775807}') as Record<string, unknown>
      await eventCalls[0]!.listener({ data: tooLarge })
      expect(storeCalls).toHaveLength(0)
      expect(logged.some((args) => String(args[0]).includes('事件 cursor 未写入')
        && String(args[0]).includes('must be <= 9223372036854775806'))).toBe(true)

      const exactBoundary = parseJsonPreservingIntegers('{"messageId":9223372036854775806}') as Record<string, unknown>
      await eventCalls[0]!.listener({ data: exactBoundary })
      expect(storeCalls).toHaveLength(1)
      expect(storeCalls[0]?.deliveryKey).toEqual(expect.any(String))
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('没有 data schema 时仍正常落库，保持旧行为', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      models: [{ id: 'model-1', key: 'meter', version: 1, title: '电表', document: JSON.stringify({ title: '电表', events: { alarm: { title: '报警' } } }) }],
      modelId: 'model-1',
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { anything: 'ok' } })
    expect(storeCalls).toHaveLength(1)
    await worker.dispose()
  })

  test('条件触发事件上升沿数据不符合 schema 时不落库', async () => {
    const condition = conditionEvent('high-pressure', 20)
    const { worker, storeCalls, eventCalls } = harness({
      events: [condition],
      connections: [{ ...CONNECTION, intervalMillis: 60_000 }],
      checkpoint: futureCheckpoint(),
      models: [modelDocument('high-pressure', { type: 'number', minimum: 100 })],
      modelId: 'model-1',
      readings: [
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 30, rawValue: 30, quality: 'OK' },
        { value: 10, rawValue: 10, quality: 'OK' },
        { value: 120, rawValue: 120, quality: 'OK' },
      ],
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      await worker.tick()
      await waitFor(() => storeCalls.length === 1, '回落后的合法上升沿')
      // 第一次上升沿（30）被 schema 丢弃；回落后再次上升的 120 才落库。
      expect(storeCalls).toHaveLength(1)
      expect(storeCalls[0]?.key).toBe('high-pressure')
      expect(storeCalls[0]?.data).toBe(120)
      expect(eventCalls).toHaveLength(0)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

  test('事件落库持续失败只做有限重试，记录错误后继续订阅', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendResult: () => new Error('database unavailable'),
    })
    const originalError = console.error
    const logged: unknown[][] = []
    console.error = (...args: unknown[]) => {
      logged.push(args)
    }
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '订阅建立')

      await eventCalls[0]!.listener({ data: { Message: '持续失败' } })

      expect(storeCalls).toHaveLength(0)
      expect(eventCalls[0]?.cancelled).toBe(0)
      expect(logged.some((args) => String(args[0]).includes('已用完 3 次尝试'))).toBe(true)
    } finally {
      console.error = originalError
      await worker.dispose()
    }
  })

  test('同一任务的轮询失败会取消事件订阅并等待它退出', async () => {
    // `collect()` 用 `Promise.all` 等待轮询与事件分支。轮询落库抛错时，若只让
    // `Promise.all` 提前 reject，事件订阅仍绑在旧装配上；任务表随即删除，下一次
    // tick 会再建一套订阅，旧订阅还可能把迟到事件写进同一个设备视图。
    const { worker, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      // 检查点已到期：轮询立即读并落库，订阅已在同一任务里建立。
      checkpoint: { connectionId: 'c-opcua', nextPollAt: Date.now() - 1, failures: 0 },
      pollAppendError: new Error('poll write failed'),
    })
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      await worker.tick()
      await waitFor(() => eventCalls.length === 1, '订阅建立')
      await waitFor(() => eventCalls[0]?.cancelled === 1, '轮询失败后取消兄弟订阅')
      // 再跑一轮确认任务表已清空且不会叠加第二套订阅；新任务会重新建一条。
      await worker.tick()
      await waitFor(() => eventCalls.length === 2, '下一轮重新建订')
      expect(eventCalls[0]?.cancelled).toBe(1)
    } finally {
      console.warn = originalWarn
      await worker.dispose()
    }
  })

})
