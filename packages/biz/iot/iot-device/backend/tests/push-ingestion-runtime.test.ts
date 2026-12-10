import { Database } from 'bun:sqlite'
import { EventEmitter } from 'node:events'
import type { MqttClient } from 'mqtt'
import { afterEach, describe, expect, test } from 'bun:test'
import type { OrmSession } from '@zjarlin/grm-db/backend'
import type { Db } from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import type { DeviceConnectionLike } from '@zjarlin/device-client-ts/backend'
import type { DeviceFrame, DeviceFrameSubscription } from '@zjarlin/device-client-ts/shared'
import { MqttSession } from '@zjarlin/mqtt-ts/backend'
import {
  PUSH_INGESTION_LOCK_KEY,
  PushIngestionRuntime,
  type PushIngestionDb,
} from '../runtime/push-ingestion-runtime.ts'
import {
  clearTelemetrySampleListeners,
  subscribeTelemetrySampleEvents,
  type TelemetrySampleEvent,
} from '../runtime/telemetry-event-bus.ts'

/**
 * 推送接入运行时（`PushIngestionRuntime`）跑真 SQLite + 假设备运行时。
 *
 * 这一层是「绑定表 → 帧订阅 → 解码 → 落库」的缝合处，旧 JVM 的失效方式都很安静：
 * 配置改了不重建订阅会一直往旧主题收；绑定删了不关连接会泄漏会话；单帧失败
 * 冒泡出去会把整条订阅打断。所以用例按这四条各钉一格，而不是只测 `pushBindings()`。
 *
 * 设备侧用替身：真实 MQTT broker 属于环境验收（见台账），单元层要证明的是
 * **运行时怎么用** `subscribeFrames()` 的返回值，包括取消路径。
 */

interface FrameRecord {
  readonly connection: DeviceConnectionLike
  readonly topics: readonly string[]
  readonly onFrame: (frame: DeviceFrame) => void | Promise<void>
  readonly signal: AbortSignal | undefined
  cancelled: boolean
}

/** 假的设备运行时：记录每次订阅，并允许测试直接投递一帧。 */
class FakeDevices {
  readonly subscriptions: FrameRecord[] = []
  readonly closed: string[] = []
  /** 前 N 次 close 抛错，用例据此验证连接清理的下一轮重试。 */
  closeFailures = 0
  disposed = false

  async subscribeFrames(
    connection: DeviceConnectionLike,
    topics: readonly string[],
    onFrame: (frame: DeviceFrame) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceFrameSubscription> {
    let settle!: (value: { readonly failed: false }) => void
    const closed = new Promise<{ readonly failed: false }>((resolve) => {
      settle = resolve
    })
    const record: FrameRecord = { connection, topics, onFrame, signal, cancelled: false }
    const stop = (): void => {
      record.cancelled = true
      settle({ failed: false })
    }
    if (signal?.aborted === true) stop()
    else signal?.addEventListener('abort', stop, { once: true })
    this.subscriptions.push(record)
    return { cancel: async () => stop(), closed }
  }

  async close(id: string): Promise<void> {
    this.closed.push(id)
    if (this.closeFailures > 0) {
      this.closeFailures -= 1
      throw new Error('close failed')
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
  }
}

/** 建订立即成功、随后立刻以 failed 结束，模拟 SUBACK 后退回的断线风暴。 */
class ImmediateFailureDevices extends FakeDevices {
  override async subscribeFrames(
    connection: DeviceConnectionLike,
    topics: readonly string[],
    onFrame: (frame: DeviceFrame) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceFrameSubscription> {
    const record: FrameRecord = { connection, topics, onFrame, signal, cancelled: false }
    this.subscriptions.push(record)
    return {
      cancel: async () => { record.cancelled = true },
      closed: Promise.resolve({ failed: true as const, error: new Error('订阅后立即断开') }),
    }
  }
}

class HeldSubscribeClient extends EventEmitter {
  connected = true
  subscribeCalls = 0
  subscribe(
    _topics: readonly string[],
    _options: unknown,
    _callback: (error: Error | null, granted: Array<{ readonly qos: number }>) => void,
  ): this {
    this.subscribeCalls += 1
    return this
  }
  end(_force: boolean, callback: () => void): void {
    this.connected = false
    callback()
  }
}

function memoryDb(): { db: PushIngestionDb; raw: Database } {
  const raw = new Database(':memory:')
  raw.run(`CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY, device_key TEXT, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_driver_binding (
    id INTEGER PRIMARY KEY, owner_node_id INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    capability_key TEXT, configuration TEXT NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_thing_binding (
    id INTEGER PRIMARY KEY, owner_node_id INTEGER, thing_model_id INTEGER,
    connection_binding_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1, capability_key TEXT, configuration TEXT NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY, identifier TEXT NOT NULL, type TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_type TEXT, source_id INTEGER,
    tenant_id INTEGER, archived INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_telemetry (
    sampled_at TIMESTAMP NOT NULL, binding_id INTEGER NOT NULL, tenant_id INTEGER,
    device_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT, raw_value TEXT,
    quality TEXT NOT NULL, error TEXT,
    received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (sampled_at, binding_id, identifier)
  )`)
  raw.run(`CREATE TABLE iot_rule_telemetry_dispatch (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    device_id INTEGER,
    tenant_id INTEGER,
    identifiers TEXT NOT NULL,
    samples TEXT,
    at_millis INTEGER NOT NULL,
    claim_token TEXT,
    lease_until INTEGER,
    dispatched_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
  )`)
  raw.run(`CREATE TABLE iot_rule_telemetry_dispatch_consume (
    dispatch_id INTEGER NOT NULL,
    rule_version_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_node_id INTEGER,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until INTEGER,
    consumed_at INTEGER,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (dispatch_id, rule_version_id)
  )`)
  raw.run(`CREATE TABLE iot_telemetry_latest (
    binding_id INTEGER NOT NULL, tenant_id INTEGER, device_id INTEGER NOT NULL,
    identifier TEXT NOT NULL, sampled_at TIMESTAMP NOT NULL, value TEXT, raw_value TEXT,
    quality TEXT NOT NULL, error TEXT, PRIMARY KEY (binding_id, identifier)
  )`)
  const db = {
    dialect: () => 'sqlite',
    query: async <R extends object>(text: string, params: readonly unknown[] = []) => {
      if (/^\s*select/i.test(text) || /\breturning\b/i.test(text)) {
        const rows = raw.query(text).all(...(params as never[])) as R[]
        return { rows, rowCount: rows.length }
      }
      const result = raw.query(text).run(...(params as never[]))
      return { rows: [] as R[], rowCount: result.changes }
    },
    transaction: async <R>(work: (session: OrmSession) => Promise<R>) => {
      const session: OrmSession = {
        query: db.query,
        get sql(): never {
          throw new Error('推送入站只走 session.query()')
        },
      }
      raw.run('BEGIN')
      try {
        const result = await work(session)
        raw.run('COMMIT')
        return result
      } catch (error) {
        raw.run('ROLLBACK')
        throw error
      }
    },
    tryLock: async () => false,
  } as unknown as PushIngestionDb
  return { db, raw }
}

const CONFIGURATION = JSON.stringify({
  transport: 'MQTT',
  endpoint: 'mqtt:tcp://broker:1883',
  subscribeTopics: ['devices/+/report'],
})

const THING_CONFIGURATION = JSON.stringify({
  recordsPath: '$.points[*]',
  timestampPath: '$.ts',
  timestampUnit: 'MILLIS',
  sourcePath: '$.source',
  sourceNumberPattern: '\\D*(\\d+)',
  mappings: [{
    indexMin: 1,
    indexMax: 9,
    sourceNodeKey: 'meter-1',
    identifierPrefix: 'property-',
    identifierWidth: 2,
    valuePath: '$.value',
  }],
})

function seed(raw: Database): void {
  raw.run("INSERT INTO iot_device(id, device_key, tenant_id) VALUES (11, 'device-1', 7)")
  raw.run("INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id) VALUES (51, 'DEVICE', 'iot_device', 11, 7)")
  raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, tenant_id, configuration)
    VALUES (21, 11, 99, ?)`, [CONFIGURATION])
  raw.run(`INSERT INTO iot_thing_binding(id, owner_node_id, thing_model_id, connection_binding_id, configuration)
    VALUES (31, 11, 41, 21, ?)`, [THING_CONFIGURATION])
  raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (41, 'property-05', '1')")
}

const PAYLOAD = new TextEncoder().encode(
  JSON.stringify({ ts: 1_724_428_800_000, points: [{ source: 'point005', value: 12.5 }] }),
)

async function waitUntil(check: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (check()) return
    await Bun.sleep(5)
  }
  throw new Error(`等待超时: ${label}`)
}

const runtimes: PushIngestionRuntime[] = []

afterEach(async () => {
  while (runtimes.length > 0) await runtimes.pop()?.dispose()
})

afterEach(() => {
  clearTelemetrySampleListeners()
})

function runtimeOf(
  db: PushIngestionDb,
  devices: FakeDevices,
  options: { readonly frameRetryAttempts?: number; readonly frameRetryDelayMillis?: number } = {},
): PushIngestionRuntime {
  const runtime = new PushIngestionRuntime(db, {
    devices: devices as unknown as DeviceClientRuntime,
    frameRetryAttempts: options.frameRetryAttempts,
    frameRetryDelayMillis: options.frameRetryDelayMillis,
  })
  runtimes.push(runtime)
  return runtime
}

interface TransientFailureDb {
  readonly db: PushIngestionDb
  failNextTransactions(count: number, error?: unknown): void
  failNextCommits(count: number, error?: unknown): void
  transactionAttempts(): number
}

/**
 * 包一层事务入口，模拟提交前与提交后的临时写库失败；查询与成功事务仍走真实 SQLite。
 *
 * 提交后失败对应真实场景里「数据库已经确认 COMMIT，但连接在回执路上断开」，调用方
 * 只能看到错误并重放同一帧。它用来证明接收时刻固定后，重放不会生成第二条历史。
 */
function withTransientFailures(db: PushIngestionDb): TransientFailureDb {
  let failures = 0
  let commitFailures = 0
  let failure: unknown = Object.assign(new Error('database is busy'), { code: 'SQLITE_BUSY' })
  let attempts = 0
  const wrapped = Object.create(db) as {
    dialect(): string
    query<R extends object>(text: string, params?: readonly unknown[]): Promise<{ rows: R[]; rowCount: number }>
    transaction<R>(work: (session: OrmSession) => Promise<R>): Promise<R>
    tryLock(key: string): Promise<boolean>
  }
  wrapped.transaction = async <R>(work: (session: OrmSession) => Promise<R>): Promise<R> => {
    attempts += 1
    if (failures > 0) {
      failures -= 1
      throw failure
    }
    const result = await db.transaction(work)
    if (commitFailures > 0) {
      commitFailures -= 1
      throw failure
    }
    return result
  }
  return {
    db: wrapped as PushIngestionDb,
    failNextTransactions(count, error) {
      failures = count
      if (error !== undefined) failure = error
    },
    failNextCommits(count, error) {
      commitFailures = count
      if (error !== undefined) failure = error
    },
    transactionAttempts: () => attempts,
  }
}

describe('PushIngestionRuntime', () => {
  test('只把启用、MQTT、endpoint 匹配且 subscribeTopics 是数组的绑定纳入期望集合', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    // 非 MQTT / endpoint 不是 mqtt: / 主题不是数组 / 绑定停用 / 设备删除，五种都不该入选。
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (22, 11, '{"transport":"TCP","endpoint":"mqtt:tcp://b:1","subscribeTopics":["a"]}')`)
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (23, 11, '{"transport":"MQTT","endpoint":"tcp://b:1","subscribeTopics":["a"]}')`)
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (24, 11, '{"transport":"MQTT","endpoint":"mqtt:tcp://b:1","subscribeTopics":"a"}')`)
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, status, configuration)
      VALUES (25, 11, 0, '{"transport":"MQTT","endpoint":"mqtt:tcp://b:1","subscribeTopics":["a"]}')`)
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (26, 99, '{"transport":"MQTT","endpoint":"mqtt:tcp://b:1","subscribeTopics":["a"]}')`)

    const runtime = runtimeOf(db, new FakeDevices())
    const bindings = await runtime.pushBindings()
    expect(bindings.map((binding) => binding.id)).toEqual(['21'])
    expect(bindings[0]).toMatchObject({
      ownerNodeId: '11',
      connectionString: 'mqtt:tcp://broker:1883',
      topics: ['devices/+/report'],
    })
  })

  test('tick 建一条帧订阅，帧回调走完整解码与落库（租户取绑定行）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)

    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')
    const subscription = devices.subscriptions[0]!
    expect(subscription.connection).toMatchObject({
      id: 'push:21',
      driverId: 'mqtt',
      protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://broker:1883',
      timeoutMillis: 15_000,
    })
    expect(subscription.topics).toEqual(['devices/+/report'])

    await subscription.onFrame({
      channel: 'devices/11/report',
      payload: PAYLOAD,
      attributes: { receivedAt: '1', retained: 'false' },
    })
    const history = raw.query('SELECT * FROM iot_telemetry').all() as Record<string, unknown>[]
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      binding_id: 21,
      device_id: 11,
      tenant_id: 99,
      identifier: 'property-05',
      quality: 'OK',
    })

    // 帧载荷是原始字节：19 位整数不能在建链之前的 UTF-8 解码/JSON 解析上丢精度。
    const precise = new TextEncoder().encode(
      '{"ts":1724428800001,"points":[{"source":"point005","value":2080523674778288136}]}',
    )
    await subscription.onFrame({
      channel: 'devices/11/report',
      payload: precise,
      // 设备时间仍取报文里的 `ts`。
      attributes: { receivedAt: '1724428800001', retained: 'false' },
    })
    const latest = raw.query("SELECT value FROM iot_telemetry_latest WHERE identifier = 'property-05'")
      .get() as { value: string }
    expect(latest.value).toBe('2080523674778288136')

    // 同一份配置再 tick 一次：不重建订阅（旧实现按 fingerprint 收敛）。
    await runtime.tick()
    await Bun.sleep(10)
    expect(devices.subscriptions).toHaveLength(1)
    expect(subscription.cancelled).toBe(false)
  })

  test('配置变化先取消旧订阅再建新的，旧连接在不再被使用时关闭', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    raw.run(`UPDATE iot_driver_binding SET configuration = ? WHERE id = 21`, [
      JSON.stringify({
        transport: 'MQTT',
        endpoint: 'mqtt:tcp://broker-2:1883',
        subscribeTopics: ['devices/+/report'],
      }),
    ])
    // 配置已提交、tick 尚未重建订阅：旧订阅的迟到帧必须被配置栅栏丢弃，
    // 不能借用新配置解码后落库。
    await devices.subscriptions[0]!.onFrame({
      channel: 'devices/11/report',
      payload: PAYLOAD,
      attributes: {},
    })
    expect(raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get()).toEqual({ n: 0 })

    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 2, '配置变化后的新订阅')
    expect(devices.subscriptions[0]?.cancelled).toBe(true)
    // 会话 id 与绑定 id 绑定（`push:<id>`）：**同一绑定换了连接串**时，新会话立刻
    // 顶替旧会话。`closeUnused()` 在这一轮看到的 `push:21` 仍在使用，所以不会
    // 调 `close` —— 真正的清理由 `DeviceClientRuntime.ensure()` 的签名变化完成。
    // 这里钉住的是「不误关新会话」：同一轮里 `push:21` 不能出现在 closed 里。
    expect(devices.closed).not.toContain('push:21')
    expect(devices.subscriptions[1]?.connection.connectionString).toBe('mqtt:tcp://broker-2:1883')
  })

  test('绑定删除后取消订阅并关闭连接', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    raw.run('UPDATE iot_driver_binding SET deleted = 1 WHERE id = 21')
    await runtime.tick()
    expect(devices.subscriptions[0]?.cancelled).toBe(true)
    expect(devices.closed).toContain('push:21')
  })

  test('旧连接关闭瞬时失败后保留记录，下一轮继续关闭', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    raw.run('UPDATE iot_driver_binding SET deleted = 1 WHERE id = 21')
    devices.closeFailures = 1
    await runtime.tick()
    expect(devices.closed).toEqual(['push:21'])
    expect(devices.subscriptions[0]?.cancelled).toBe(true)

    await runtime.tick()
    expect(devices.closed).toEqual(['push:21', 'push:21'])
  })

  test('单帧解码/写库失败只记日志，订阅不被中断', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const warnings: string[] = []
    const runtime = new PushIngestionRuntime(db, {
      devices: devices as unknown as DeviceClientRuntime,
      logger: {
        info: () => undefined,
        warn: (message) => warnings.push(String(message)),
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    await subscription.onFrame({
      channel: 'devices/11/report',
      payload: new TextEncoder().encode('{坏 JSON'),
      attributes: {},
    })
    expect(subscription.cancelled).toBe(false)
    expect(warnings).toContain('MQTT 报文处理失败')
    // 后续正常帧仍能写入。
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
  })

  test('建订后立即断开会持续放大退避，不会每轮重置为第一次等待', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new ImmediateFailureDevices()
    const failures: number[] = []
    const runtime = new PushIngestionRuntime(db, {
      devices: devices as unknown as DeviceClientRuntime,
      backoffBaseMillis: 1,
      logger: {
        info: () => undefined,
        warn: (message: string, details?: unknown) => {
          if (message !== 'MQTT 接入订阅中断') return
          const value = typeof details === 'object' && details !== null
            ? (details as { readonly failures?: unknown }).failures
            : undefined
          if (typeof value === 'number') failures.push(value)
        },
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    try {
      await runtime.tick()
      await waitUntil(() => failures.length >= 4, '连续四次订阅失败')
      expect(failures.slice(0, 4)).toEqual([1, 2, 3, 4])
    } finally {
      await runtime.dispose()
    }
  })

  test('临时写库失败按有限次数重试，成功后只留一条历史，latest 正常更新', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    faults.failNextTransactions(1)
    const devices = new FakeDevices()
    const runtime = runtimeOf(faults.db, devices, { frameRetryDelayMillis: 0 })
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    await devices.subscriptions[0]!.onFrame({
      channel: 'devices/11/report',
      payload: PAYLOAD,
      attributes: {},
    })
    expect(faults.transactionAttempts()).toBe(2)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    expect((raw.query("SELECT value, quality FROM iot_telemetry_latest WHERE identifier = 'property-05'")
      .get() as { value: string; quality: string })).toEqual({ value: '12.5', quality: 'OK' })
  })

  test('事务提交后回执失败时复用接收时刻重放，历史与规则事件都只产生一次', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    const devices = new FakeDevices()
    const runtime = runtimeOf(faults.db, devices, { frameRetryDelayMillis: 0 })
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    // 订阅必须在首帧之前装好。首帧成功后总线会立即同步派发，晚订阅只会记录空。
    faults.failNextCommits(2)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    // 报文不带设备时间，解码器的兜底就是接收时刻；固定它才能让重放命中同一主键。
    const receivedAt = 1_724_428_800_000
    const payloadWithoutTimestamp = new TextEncoder().encode(
      JSON.stringify({ points: [{ source: 'point005', value: 12.5 }] }),
    )
    await devices.subscriptions[0]!.onFrame({
      channel: 'devices/11/report',
      payload: payloadWithoutTimestamp,
      attributes: { receivedAt: String(receivedAt) },
    })

    // 回执丢失后调用方不能确认提交结果。实时总线只在拿到已提交派发头时发布，
    // 这里应静默交给补扫；持久派发头已经落库，规则不会漏，但不能重复执行。
    unsubscribe()
    expect(faults.transactionAttempts()).toBe(3)
    expect(events).toHaveLength(0)
    const dispatch = raw.query(
      'SELECT identifiers, samples, dispatched_at FROM iot_rule_telemetry_dispatch',
    ).get() as { readonly identifiers?: string; readonly samples?: string; readonly dispatched_at?: unknown } | null
    expect(dispatch).not.toBeNull()
    expect(JSON.parse(String(dispatch?.identifiers))).toEqual(['property-05'])
    expect(JSON.parse(String(dispatch?.samples))).toEqual([{
      identifier: 'property-05',
      value: 12.5,
      quality: 'OK',
      sourceTimeMillis: receivedAt,
      error: null,
    }])
    expect(dispatch?.dispatched_at).toBeNull()
    const history = raw.query('SELECT sampled_at, value FROM iot_telemetry').all()
    expect(history).toEqual([{ sampled_at: receivedAt, value: '12.5' }])
    expect((raw.query("SELECT sampled_at, value FROM iot_telemetry_latest WHERE identifier = 'property-05'")
      .get() as { sampled_at: number; value: string })).toEqual({
      sampled_at: receivedAt,
      value: '12.5',
    })
  })

  test('提交前失败不会把已有同时间戳样本当作提交回执补发', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    const devices = new FakeDevices()
    const runtime = runtimeOf(faults.db, devices, { frameRetryDelayMillis: 0 })
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect(events).toHaveLength(1)

    // 这次故障发生在 COMMIT 之前。已有 latest 值不能因此被误判成“回执丢失”，
    // 进而给同一条重放再发一次规则事件。
    faults.failNextTransactions(1)
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })

    unsubscribe()
    expect(faults.transactionAttempts()).toBe(3)
    expect(events).toHaveLength(1)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    // 第二次事务在 COMMIT 之前失败并回滚：派发头只能来自第一次成功提交，
    // 不能把失败事务里的半成品样本留给补扫。
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch').get() as { n: number }).n).toBe(1)
  })

  test('校验错误是确定性失败，不重试且订阅仍处理后续帧', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    faults.failNextTransactions(3, platformError('validation', '设备尚未配置可用的物模型接入映射'))
    const devices = new FakeDevices()
    const warnings: Array<Record<string, unknown>> = []
    const runtime = new PushIngestionRuntime(faults.db, {
      devices: devices as unknown as DeviceClientRuntime,
      frameRetryAttempts: 3,
      frameRetryDelayMillis: 0,
      logger: {
        info: () => undefined,
        warn: (_message, details) => warnings.push(details as Record<string, unknown>),
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect(faults.transactionAttempts()).toBe(1)
    expect(warnings[0]).toMatchObject({ attempt: 1, maxAttempts: 3, retryable: false })
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)

    faults.failNextTransactions(0)
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
  })

  test('持续写库失败达到上限后告警，但不取消订阅，下一帧仍可成功', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    faults.failNextTransactions(2)
    const devices = new FakeDevices()
    const warnings: Array<Record<string, unknown>> = []
    const runtime = new PushIngestionRuntime(faults.db, {
      devices: devices as unknown as DeviceClientRuntime,
      frameRetryAttempts: 2,
      frameRetryDelayMillis: 0,
      logger: {
        info: () => undefined,
        warn: (_message, details) => warnings.push(details as Record<string, unknown>),
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect(faults.transactionAttempts()).toBe(2)
    expect(warnings[0]).toMatchObject({ attempt: 2, maxAttempts: 2, retryable: true })
    expect(subscription.cancelled).toBe(false)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)

    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
  })

  test('重试等待期间取消会立即结束帧回调，不再尝试写库', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    faults.failNextTransactions(3)
    const devices = new FakeDevices()
    const runtime = runtimeOf(faults.db, devices, {
      frameRetryAttempts: 3,
      frameRetryDelayMillis: 1_000,
    })
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const frameDone = devices.subscriptions[0]!.onFrame({
      channel: 'devices/11/report',
      payload: PAYLOAD,
      attributes: {},
    })
    await waitUntil(() => faults.transactionAttempts() === 1, '首次写库尝试')
    const stopped = await Promise.race([
      runtime.dispose().then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])
    expect(stopped).toBe('done')
    await frameDone
    expect(faults.transactionAttempts()).toBe(1)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)
  })

  test('非临时程序错误不重放，立即告警并保持订阅消费', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const faults = withTransientFailures(db)
    faults.failNextTransactions(1, new TypeError('unexpected shape'))
    const devices = new FakeDevices()
    const warnings: Array<Record<string, unknown>> = []
    const runtime = new PushIngestionRuntime(faults.db, {
      devices: devices as unknown as DeviceClientRuntime,
      frameRetryAttempts: 3,
      frameRetryDelayMillis: 0,
      logger: {
        info: () => undefined,
        warn: (_message, details) => warnings.push(details as Record<string, unknown>),
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect(faults.transactionAttempts()).toBe(1)
    expect(warnings[0]).toMatchObject({ attempt: 1, maxAttempts: 3, retryable: false })
    expect(subscription.cancelled).toBe(false)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)

    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
  })

  test('非法 UTF-8 帧只告警，不写成有效遥测，也不覆盖 latest', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const devices = new FakeDevices()
    const warnings: string[] = []
    const runtime = new PushIngestionRuntime(db, {
      devices: devices as unknown as DeviceClientRuntime,
      logger: {
        info: () => undefined,
        warn: (message) => warnings.push(String(message)),
        error: () => undefined,
      },
    })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '第一条订阅')

    const subscription = devices.subscriptions[0]!
    const prefix = new TextEncoder().encode(
      '{"ts":1724428800000,"points":[{"source":"point005","value":"',
    )
    const suffix = new TextEncoder().encode('"}]}')
    const malformed = new Uint8Array([...prefix, 0xff, ...suffix])
    await subscription.onFrame({ channel: 'devices/11/report', payload: malformed, attributes: {} })
    expect(subscription.cancelled).toBe(false)
    expect(warnings).toContain('MQTT 报文处理失败')
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry_latest').get() as { n: number }).n).toBe(0)

    // 坏帧不能留下残余状态；下一条合法帧仍按原文写入，最新值没有被 U+FFFD 污染。
    await subscription.onFrame({ channel: 'devices/11/report', payload: PAYLOAD, attributes: {} })
    expect((raw.query('SELECT quality, value FROM iot_telemetry_latest').get() as {
      readonly quality: string
      readonly value: string
    })).toEqual({ quality: 'OK', value: '12.5' })
  })

  test('配置解析失败只跳过该绑定，不影响同一轮其它绑定收敛', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    // 用合法 JSON、但 `transport` 是别的类型：它过得了 `json_extract`，
    // 走到 `filter` 时被稳定地排除。**非法 JSON 文本**会让 SQLite 的
    // `json_extract` 在整条 SELECT 上抛错（旧 JVM 同一个谓词也一样），
    // 那是「坏数据拖垮整轮」，不属于本用例要证明的逐条容错。
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (22, 11, '{"transport":42,"endpoint":"mqtt:tcp://b:1","subscribeTopics":["a"]}')`)
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)
    await runtime.tick()
    await waitUntil(() => devices.subscriptions.length === 1, '有效绑定的订阅')
    expect(devices.subscriptions[0]?.connection.id).toBe('push:21')
  })

  test('单条配置原文是坏 JSON 时，`pushBindings()` 明确失败（旧 JVM 同一谓词也抛）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, configuration)
      VALUES (22, 11, '{not json')`)
    const runtime = runtimeOf(db, new FakeDevices())
    // 这是数据缺陷，不是「跳过一条继续跑」：把坏行静默跳过会让这台网关的
    // 推送接入看起来正常，却永远收不到数据。运行时的单轮 catch 会记录并在
    // 下一轮重试，修复数据后自动恢复。
    await expect(runtime.pushBindings()).rejects.toThrow()
  })

  test('建链挂起时 dispose 不被卡住：取消在 connect 阶段立刻返回', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    // 用真实 `DeviceClientRuntime`：它的建链取消语义才是这里要证明的东西。
    // MQTT 会话的 `connect()` 会等 TCP/TLS/SUBACK（生产超时 15 秒），停推送时
    // 不能一直等旧 broker；`dispose()` 必须能在挂起的建链上直接返回。
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const connectCalls: number[] = []
    const session = {
      async connect() {
        connectCalls.push(1)
        await gate
      },
      async subscribe() {},
      async read() { return [] },
      async write() {},
      isConnected() { return true },
      async close() {},
      async *frames() { yield* [] },
    }
    const devices = new DeviceClientRuntime([{
      driverIds: ['mqtt'],
      supportsFrames: true,
      createSession: () => session,
    }])
    const runtime = new PushIngestionRuntime(db, { devices })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => connectCalls.length === 1, '建链开始')

    const disposed = await Promise.race([
      runtime.dispose().then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])
    expect(disposed).toBe('done')
    release()
  })

  test('真实 MQTT 会话 SUBACK 永不回调时 dispose 有界返回', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const mqttClient = new HeldSubscribeClient()
    const settings = {
      broker: 'mqtt://127.0.0.1:1883',
      protocolVersion: 4 as const,
      qos: 1 as const,
      maxAgeMillis: 10_000,
      keepAliveSeconds: 10,
      connectTimeoutMs: 1_000,
      ackTimeoutMs: 5_000,
      clientId: 'push-dispose-suback',
    }
    const session = new MqttSession(settings, () => {
      queueMicrotask(() => mqttClient.emit('connect'))
      return mqttClient as unknown as MqttClient
    }, 20)
    const devices = new DeviceClientRuntime([{
      driverIds: ['mqtt'],
      supportsFrames: true,
      createSession: () => session,
    }], 20)
    const runtime = new PushIngestionRuntime(db, { devices })
    runtimes.push(runtime)
    await runtime.tick()
    await waitUntil(() => mqttClient.subscribeCalls === 1, 'SUBSCRIBE 已发出')

    const outcome = await Promise.race([
      runtime.dispose().then(() => 'done' as const),
      Bun.sleep(500).then(() => 'timeout' as const),
    ])
    expect(outcome).toBe('done')
  })

  test('锁键与旧 JVM 一致，dispose 释放设备运行时', async () => {
    expect(PUSH_INGESTION_LOCK_KEY).toBe('iot.push-ingestion.runtime')
    const { db } = memoryDb()
    const devices = new FakeDevices()
    const runtime = runtimeOf(db, devices)
    await runtime.dispose()
    expect(devices.disposed).toBe(true)
    // `afterEach` 会再 dispose 一次；重复调用必须安全（dispose 幂等）。
    await runtime.dispose()
  })
})
