import { describe, expect, test } from 'bun:test'
import type {
  DeviceClientRuntime,
  DeviceEvent,
  DeviceEventSubscription,
} from '@zjarlin/device-client-ts/backend'
import type { AssemblyView, ConnectionConfiguration, EventBinding } from '../../shared/assembly.ts'
import { CollectionWorker } from '../runtime/collection-worker.ts'
import type { AssemblyViewService } from '../service/assembly-view-service.ts'
import type { PlcRuntime } from '../runtime/plc-runtime.ts'
import type { ActiveAssembly, RuntimeTelemetryStore } from '../runtime/telemetry-store.ts'

/**
 * 采集 worker 的事件任务接线。
 *
 * 这里不碰真实 OPC UA：`DeviceClientRuntime` 用最小假实现替代，只回答 worker
 * 真正会问的四件事——支持不支持事件、建订阅、连接是否还在、关闭。断言落在
 * 「有没有为正确的连接建订阅」「回调有没有带 revision 视图交给 store」
 * 「abort 后取消函数有没有被调用」，以及条件事件和协议不支持时**不**建订阅。
 *
 * `tickIntervalMs` 设为 0 是为了把运行期调度单独交给用例控制；worker 自己的
 * 1 秒 tick 间隔不应决定测试要不要 sleep。
 */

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

interface EventCall {
  readonly connection: ConnectionConfiguration
  readonly subscription: DeviceEventSubscription
  readonly listener: (event: DeviceEvent) => void | Promise<void>
  cancelled: number
}

interface StoredEvent {
  readonly view: Pick<AssemblyView, 'nodeId' | 'revision'>
  readonly key: string
  readonly source: string
  readonly data: unknown
  readonly sourceTimeMillis?: number
}

function active(): ActiveAssembly {
  return { nodeId: '10', deviceId: 'device-1', tenantId: 7, revision: '12' }
}

function view(events: readonly EventBinding[], connections: readonly ConnectionConfiguration[] = [CONNECTION]): AssemblyView {
  return {
    owner: { kind: 'DEVICE', id: 'device-1' },
    nodeId: '10',
    revision: '12',
    configuration: {
      expectedRevision: '12',
      enabled: true,
      modelId: null,
      productId: null,
      components: [],
      connectionId: null,
      connections,
      properties: [{ id: 'p1', key: 'pressure', connectionId: 'c-opcua', readAddress: 'ns=2;s=P', scale: 1, offset: 0, quadratic: 0 }],
      actions: [],
      events: [...events],
    },
    models: [],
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

interface Harness {
  readonly worker: CollectionWorker
  readonly storeCalls: StoredEvent[]
  readonly eventCalls: EventCall[]
}

function harness(options: {
  readonly events: readonly EventBinding[]
  readonly supportsEvents?: boolean
  readonly appendAccepted?: boolean
  /** 逐次决定落库结果；抛出的错误模拟数据库瞬时失败。 */
  readonly appendResult?: (attempt: number) => boolean | Error
  readonly connections?: readonly ConnectionConfiguration[]
}): Harness {
  const storeCalls: StoredEvent[] = []
  const eventCalls: EventCall[] = []
  const target = view(options.events, options.connections)
  let appendAttempt = 0
  const store = {
    active: async () => [active()],
    checkpoints: async () => new Map(),
    append: async () => true,
    appendObservedEvent: async (current: Pick<AssemblyView, 'nodeId' | 'revision'>, event: StoredEvent) => {
      appendAttempt += 1
      const result = options.appendResult?.(appendAttempt)
      if (result instanceof Error) throw result
      storeCalls.push({
        view: { nodeId: current.nodeId, revision: current.revision },
        key: event.key,
        source: event.source,
        data: event.data,
        ...(event.sourceTimeMillis === undefined ? {} : { sourceTimeMillis: event.sourceTimeMillis }),
      })
      if (result !== undefined) return result
      return options.appendAccepted ?? true
    },
    flushHistory: () => [],
    appendHistory: async () => true,
  } as unknown as RuntimeTelemetryStore
  const views = { view: async () => target } as unknown as AssemblyViewService
  const plc = { close: async () => undefined } as unknown as PlcRuntime
  const devices = {
    supports: (connection: ConnectionConfiguration) => connection.driverId === 'opcua',
    supportsEvents: () => options.supportsEvents ?? true,
    isConnected: () => true,
    readMany: async (_connection: ConnectionConfiguration, addresses: readonly string[]) =>
      addresses.map(() => ({ value: 1, rawValue: 1, quality: 'OK' })),
    subscribeEvents: async (
      connection: ConnectionConfiguration,
      subscription: DeviceEventSubscription,
      listener: (event: DeviceEvent) => void | Promise<void>,
    ) => {
      const call: EventCall = { connection, subscription, listener, cancelled: 0 }
      eventCalls.push(call)
      let cancelled = false
      return async () => {
        if (cancelled) return
        cancelled = true
        call.cancelled += 1
      }
    },
    close: async () => undefined,
  } as unknown as DeviceClientRuntime
  const worker = new CollectionWorker(views, store, plc, devices, { tickIntervalMs: 0, maxRetries: 1 })

  return { worker, storeCalls, eventCalls }
}

async function waitFor(condition: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 2_000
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
    expect(call.subscription).toEqual({ address: 'ns=2;s=Events', fields: ['Message', 'Time'] })

    await call.listener({ data: { Message: '过载', Time: 1_900_000_000_000 }, sourceTimeMillis: 1_900_000_000_000 })
    expect(storeCalls).toEqual([{
      view: { nodeId: '10', revision: '12' },
      key: 'alarm',
      source: 'opcua',
      data: { Message: '过载', Time: 1_900_000_000_000 },
      sourceTimeMillis: 1_900_000_000_000,
    }])

    await worker.dispose()
    expect(call.cancelled).toBe(1)
  })

  test('dispose 会取消所有事件订阅，并等待任务退出', async () => {
    const { worker, eventCalls } = harness({ events: [subscriptionEvent('alarm')] })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await worker.dispose()
    expect(eventCalls[0]?.cancelled).toBe(1)
  })

  test('条件触发事件不建协议订阅（规则引擎未接入）', async () => {
    const condition: EventBinding = {
      key: 'high-pressure',
      condition: { propertyKey: 'pressure', operator: 'GREATER', value: 1 },
      intervalMillis: 1_000,
    }
    const { worker, eventCalls } = harness({ events: [condition] })
    await worker.tick()
    await Bun.sleep(50)
    expect(eventCalls).toHaveLength(0)
    await worker.dispose()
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

  test('事件落库一次瞬时失败后重试成功，订阅不被打断', async () => {
    const { worker, storeCalls, eventCalls } = harness({
      events: [subscriptionEvent('alarm')],
      appendResult: (attempt) => attempt === 1 ? new Error('database is locked') : true,
    })
    await worker.tick()
    await waitFor(() => eventCalls.length === 1, '订阅建立')

    await eventCalls[0]!.listener({ data: { Message: '重试' } })
    await waitFor(() => storeCalls.length === 1, '重试后落库')

    expect(storeCalls).toHaveLength(1)
    expect(eventCalls[0]?.cancelled).toBe(0)
    await worker.dispose()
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
})
