/**
 * 已提交事件补扫在**真 sql.js** 上的实体映射。
 *
 * ## 为什么不能只测 `eventOf()` 或 `queries()` 桩
 *
 * 补扫读取的是 `IotObservedEvent` 描述符上的列：
 *
 * - `id` / `deviceNodeId` / `tenantId` 是 `bigint`，`queries()` 会投影成
 *   `cast(... as text)`；
 * - `sourceTime` / `receivedAt` 标了 `readAs: 'text'`，同样投影成文本；
 * - SQLite 的 `TIMESTAMP` 实际存整数毫秒，于是 `cast` 之后交回的是
 *   `"1900000000000"` 而不是 ISO 文本；
 * - `data` 是 TEXT，经 `parseJsonPreservingNumbers()` 保真成对象。
 *
 * 任何一层换成手写行都会掩盖缺陷。这里建真表、插真行、让真实 `Db.queries()`
 * 按描述符投影，只把派发器换成记录器 —— 补扫器的读取与归一整条链路都跑真代码。
 *
 * ## 为什么放在 `iot-device` 而不是 `iot-alert`
 *
 * 事件表与它的实体描述符属于本包；规则包刻意不依赖本包，只按字段形状声明
 * `RuleObservedEvent`。夹具通过 tgm-ext 打开独立的内存 SQLite。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { RuleEventDispatcher, type RuleEventDispatchResult, type RuleObservedEvent } from '../../../iot-alert/backend/service/rule-event-dispatcher.ts'
import { RuleEventReplayScanner } from '../../../iot-alert/backend/service/rule-event-replay.ts'
import { RuleStore } from '../../../iot-alert/backend/service/rule-store.ts'
import { IotObservedEvent } from '../assembly-entities.ts'

/**
 * 只注册事件表。
 *
 * 本用例只建 `iot_observed_event` 一张表；直接取 `IotObservedEvent` 而不是
 * 整包实体，避免某天别的表改了主键形状时这条用例跟着无关地抖动。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [grmModelOf(IotObservedEvent)]

/**
 * 建表逐字照 SQLite 迁移 `V20260927_020000__iot_assembly.sql`。
 *
 * `source_time` / `received_at` 在迁移里是 `TIMESTAMP`。SQLite 没有原生时间类型，
 * 采集侧写入的是整数毫秒，所以这里的种子也写整数。
 */
const SCHEMA = `CREATE TABLE iot_observed_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_node_id INTEGER NOT NULL,
  tenant_id INTEGER,
  configuration_revision TEXT NOT NULL,
  interaction_key TEXT NOT NULL,
  source TEXT NOT NULL,
  source_channel TEXT,
  source_time TIMESTAMP,
  received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
  data TEXT,
  rule_dispatched_at TIMESTAMP
)`

/**
 * 事件收口查询还会检查同事件的未完成版本。这里建真实消费账本的最小子集，
 * 不注册它的实体描述符：补扫只通过裸 SQL 的 NOT EXISTS 读它。
 */
const CONSUME_SCHEMA = `CREATE TABLE iot_rule_event_consume (
  observed_event_id INTEGER NOT NULL,
  rule_version_id INTEGER NOT NULL,
  tenant_id INTEGER,
  device_node_id INTEGER,
  state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
  claim_token TEXT,
  lease_until INTEGER,
  consumed_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
  PRIMARY KEY (observed_event_id, rule_version_id)
)`

/**
 * 遥测补扫会在每轮查询待派发头。这里的断言只覆盖事件通道；空表让同一轮
 * 的遥测通道没有待办，同时保留真实 SQL 形状，不能用“临时关掉补扫”绕过。
 */
const TELEMETRY_SCHEMA = `
CREATE TABLE iot_rule_telemetry_dispatch (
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
)`

/** 记录补扫交给派发器的事件；不启动规则库。 */
class RecordingDispatcher {
  readonly batches: RuleObservedEvent[][] = []
  readonly results: RuleEventDispatchResult[] = []
  /** 固定替代每一次派发结果，用于验证持续失败的恢复路径。 */
  resultOverride: RuleEventDispatchResult | null = null
  /** 为 true 时模拟派发器在返回前抛错，用于验证异常路径的重试起点。 */
  throwOnReplay = false

  async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
    this.batches.push([...events])
    if (this.throwOnReplay) throw new Error('派发失败')
    return this.results.shift() ?? this.resultOverride
      ?? { scanned: events.length, executed: events.length, failed: 0 }
  }
}

interface Fixture {
  readonly db: Db
  readonly raw: ReturnType<typeof createMemoryDatabase>
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw.native, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-rule-event-replay-tests', models)
  await db.ready()
  await db.connection().query(SCHEMA)
  await db.connection().query(CONSUME_SCHEMA)
  await db.connection().query(TELEMETRY_SCHEMA)
  await db.connection().query(`CREATE TABLE iot_rule_telemetry_dispatch_consume (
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
  return {
    db,
    raw,
    dispose: async () => {
      await fiber.dispose()
      raw.close()
    },
  }
}

/**
 * 19 位事件编号与租户编号都越过 double 精度。
 *
 * 低三位非零才能看出舍入：`Number('9007199254740993')` 先变成
 * `9007199254740992`。租户同理，用来证明 `tenantId` 没在投影里过 `Number()`。
 */
const EVENT_ID = '9007199254740993'
const TENANT_ID = '9007199254740995'
const NODE_ID = '9007199254740997'
// 固定为「模块加载前的最近一分钟」，避免写死未来时刻；回看窗口按 1 小时取。
const RECEIVED_AT = Date.now() - 60_000
const SOURCE_TIME = RECEIVED_AT - 333

function seed(fixture: Fixture): void {
  fixture.raw.run(
    `INSERT INTO iot_observed_event(
       id, device_node_id, tenant_id, configuration_revision,
       interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [EVENT_ID, NODE_ID, TENANT_ID, '5', 'alarm', 'MQTT', 'plant/pump-1/alarm', SOURCE_TIME, RECEIVED_AT,
      '{"Severity":500,"Message":"泵过载"}'],
  )
  // 第二条：源时间缺席、载荷是标量，且落库时间就在回看窗口内。
  fixture.raw.run(
    `INSERT INTO iot_observed_event(
       id, device_node_id, tenant_id, configuration_revision,
       interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ['9007199254740994', NODE_ID, null, '5', 'highPressure', 'POLLING', null, null, Date.now() - 30_000, '30'],
  )
}

describe('已提交事件补扫（内存 SQLite）', () => {
  test('实时零命中写回完成时间，重启后的扫描只读剩余事件', async () => {
    const fixture = await openDatabase()
    try {
      seed(fixture)
      const store = new RuleStore(fixture.db)
      const live = new RuleEventDispatcher({
        activeVersions: async () => [],
        markObservedEventDispatched: store.markObservedEventDispatched.bind(store),
      } as never, {} as never)
      const result = await live.dispatchObserved({
        eventId: EVENT_ID, nodeId: NODE_ID, deviceId: '', tenantId: TENANT_ID,
        key: 'alarm', source: 'MQTT', sourceChannel: 'plant/pump-1/alarm',
        sourceTimeMillis: SOURCE_TIME, receivedAtMillis: RECEIVED_AT, data: {},
      })
      expect(result).toEqual({ scanned: 0, executed: 0, failed: 0 })
      const recorded = new RecordingDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, recorded as never)
      await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
      expect(recorded.batches.flat().map((event) => event.eventId)).toEqual(['9007199254740994'])
    } finally {
      await fixture.dispose()
    }
  })

  test('真实描述符投影：19 位编号保持文本，毫秒时间不经 Date.parse 归零', async () => {
    const fixture = await openDatabase()
    try {
      seed(fixture)
      const dispatcher = new RecordingDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)

      // 回看窗口覆盖第一条的落库时间，并允许第二条（Date.now()）进入。
      const result = await scanner.tick({ lookbackMillis: 60 * 60 * 1000, batchSize: 10 })

      expect(result).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
      // 补扫逐条派发，才能把失败或延后精确归到具体事件编号。
      expect(dispatcher.batches).toHaveLength(2)
      const [first, second] = dispatcher.batches.flat()
      expect(first).toEqual({
        eventId: EVENT_ID,
        nodeId: NODE_ID,
        deviceId: '',
        tenantId: TENANT_ID,
        key: 'alarm',
        source: 'MQTT',
        sourceChannel: 'plant/pump-1/alarm',
        sourceTimeMillis: SOURCE_TIME,
        receivedAtMillis: RECEIVED_AT,
        data: { Severity: 500, Message: '泵过载' },
      })
      expect(second?.eventId).toBe('9007199254740994')
      expect(second?.tenantId).toBeNull()
      expect(second?.sourceTimeMillis).toBeNull()
      expect(second).not.toHaveProperty('sourceChannel')
      // 这条的 receivedAt 是 `Date.now()`，只断言它是一个可用的毫秒值；修前会
      // 因文本解析失败退回 0，表现为「补扫看到的事件发生在 1970 年」。
      expect(second?.receivedAtMillis).toBeGreaterThan(0)
      expect(second?.data).toBe(30)
      // 第二条也进入了同一轮，说明时间窗不是只读到第一条就停。
      expect(first?.receivedAtMillis).toBe(RECEIVED_AT)
    } finally {
      await fixture.dispose()
    }
  })

  test('第二轮按事件编号游标读取，不重复派发同一批', async () => {
    const fixture = await openDatabase()
    try {
      seed(fixture)
      const dispatcher = new RecordingDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)
      const options = { lookbackMillis: 60 * 60 * 1000, batchSize: 10 }

      await scanner.tick(options)
      const second = await scanner.tick(options)

      expect(second).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
      expect(dispatcher.batches).toHaveLength(2)
    } finally {
      await fixture.dispose()
    }
  })

  test('派发器抛错跨过回看窗口后仍按失败编号精确重试', async () => {
    const fixture = await openDatabase()
    try {
      seed(fixture)
      const dispatcher = new RecordingDispatcher()
      dispatcher.throwOnReplay = true
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)

      await expect(scanner.tick({ lookbackMillis: 60 * 60 * 1000, batchSize: 10 }))
        .rejects.toThrow('派发失败')

      // 错误持续超过原回看窗口：第二轮只给 1 毫秒窗口，真实 ``queries()``
      // 仍必须按失败编号的 `oneOf` 读到这两条事件。
      expect(dispatcher.batches).toHaveLength(2)
      dispatcher.throwOnReplay = false
      const retry = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
      expect(retry).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
      expect(dispatcher.batches.slice(2).flat().map((event) => event.eventId))
        .toEqual([EVENT_ID, '9007199254740994'])

      const done = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
      expect(done.replayed).toBe(0)
    } finally {
      await fixture.dispose()
    }
  })

  test('延后事件跨过回看窗口后仍按编号精确重试', async () => {
    const fixture = await openDatabase()
    try {
      seed(fixture)
      const dispatcher = new RecordingDispatcher()
      // 模拟另一个实例持有租约：首轮两条事件都延后。
      dispatcher.results.push(
        { scanned: 1, executed: 0, failed: 0, deferred: 1 },
        { scanned: 1, executed: 0, failed: 0, deferred: 1 },
      )
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)

      const first = await scanner.tick({ lookbackMillis: 60 * 60 * 1000, batchSize: 10 })
      expect(first).toEqual({ scanned: 2, executed: 0, failed: 0, replayed: 2, deferred: 2 })

      // 两条种子事件都远早于 1 毫秒回看窗口。若延后后仍按时间窗重读，
      // 第二轮会得到 0 条并永久丢掉这两条事件。
      const retry = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
      expect(retry).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
      expect(dispatcher.batches.slice(2).flat().map((event) => event.eventId))
        .toEqual([EVENT_ID, '9007199254740994'])

      const done = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
      expect(done.replayed).toBe(0)
    } finally {
      await fixture.dispose()
    }
  })

  test('失败事件超过重试批次时环形轮转，不让最前面的永久失败占满配额', async () => {
    const fixture = await openDatabase()
    try {
      for (const id of ['101', '102', '103', '104']) {
        fixture.raw.run(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [id, '3001', null, '5', `alarm-${id}`, 'opcua', null, null, Date.now(), `{"id":${id}}`],
        )
      }
      class TailRecoversDispatcher {
        readonly calls: string[] = []
        readonly attempted = new Set<string>()

        async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
          const event = events[0]!
          this.calls.push(event.eventId)
          // 101、102 永久失败；103、104 首次失败、之后恢复。
          if (event.eventId === '101' || event.eventId === '102') {
            return { scanned: 1, executed: 0, failed: 1 }
          }
          if (!this.attempted.has(event.eventId)) {
            this.attempted.add(event.eventId)
            return { scanned: 1, executed: 0, failed: 1 }
          }
          return { scanned: 1, executed: 1, failed: 0 }
        }
      }
      const dispatcher = new TailRecoversDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)
      const options = { lookbackMillis: 60 * 60 * 1000, batchSize: 2 }

      // 第一轮发现 101、102，两条都失败。
      const first = await scanner.tick(options)
      expect(first).toEqual({ scanned: 2, executed: 0, failed: 2, replayed: 2 })

      // 第二轮重试 101、102（仍失败），发现通道读到 103、104（首次失败）。
      const second = await scanner.tick(options)
      expect(second).toEqual({ scanned: 4, executed: 0, failed: 4, replayed: 4 })
      expect(dispatcher.calls).toEqual(['101', '102', '101', '102', '103', '104'])

      // 四条都已进入重试集合。下一轮先从游标之后取 103、104，两条恢复成功；
      // 发现通道回绕后又看到仍失败的 101、102。若没有环形重试，103、104 会被
      // 101、102 的永久失败永久饿死。
      const recovered = await scanner.tick(options)
      expect(recovered).toEqual({ scanned: 4, executed: 2, failed: 2, replayed: 4 })
      expect(dispatcher.calls.slice(6)).toEqual(['103', '104', '101', '102'])

      // 成功事件移出集合后，游标回绕到仍然失败的 101、102，继续精确重试。
      const tail = await scanner.tick(options)
      expect(tail).toEqual({ scanned: 2, executed: 0, failed: 2, replayed: 2 })
      expect(dispatcher.calls.slice(10)).toEqual(['101', '102'])
    } finally {
      await fixture.dispose()
    }
  })

  test('持续满批时强制回绕，晚提交的小编号不会因新流量永久饥饿', async () => {
    const fixture = await openDatabase()
    try {
      for (const id of Array.from({ length: 18 }, (_, index) => String(100 + index))) {
        fixture.raw.run(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [id, '3001', null, '5', `alarm-${id}`, 'opcua', null, null, Date.now(), `{"id":${id}}`],
        )
      }
      const dispatcher = new RecordingDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)
      const options = { lookbackMillis: 60 * 60 * 1000, batchSize: 1 }

      await scanner.tick(options)
      // 游标已越过 5；每个后续轮次追加一条更高编号，始终让向前读取保持满批。
      fixture.raw.run(
        `INSERT INTO iot_observed_event(
           id, device_node_id, tenant_id, configuration_revision,
           interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        ['5', '3001', null, '5', 'late-commit', 'opcua', null, null, Date.now(), '{"late":true}'],
      )
      for (let index = 0; index < 20; index += 1) {
        await scanner.tick(options)
        fixture.raw.run(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [String(200 + index), '3001', null, '5', `continuous-${index}`, 'opcua', null, null,
            Date.now(), `{"id":${200 + index}}`],
        )
      }

      const calls = dispatcher.batches.flat().map((event) => event.eventId)
      expect(calls).toContain('5')
      expect(calls.filter((eventId) => eventId === '5')).toHaveLength(1)
    } finally {
      await fixture.dispose()
    }
  })

  test('首条事件永久失败不会饿死发现通道：batchSize=2 时第三轮事件仍被派发', async () => {
    const fixture = await openDatabase()
    try {
      for (const id of ['101', '102', '103']) {
        fixture.raw.run(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [id, '3001', null, '5', `alarm-${id}`, 'opcua', null, null, Date.now(), `{"id":${id}}`],
        )
      }
      class FirstAlwaysFailsDispatcher {
        readonly calls: string[] = []

        async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
          const event = events[0]!
          this.calls.push(event.eventId)
          if (event.eventId === '101') return { scanned: 1, executed: 0, failed: 1 }
          return { scanned: 1, executed: 1, failed: 0 }
        }
      }
      const dispatcher = new FirstAlwaysFailsDispatcher()
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)
      const options = { lookbackMillis: 60 * 60 * 1000, batchSize: 2 }

      // 第一轮恰好发现 101、102；101 永久失败，102 成功。
      const first = await scanner.tick(options)
      expect(first).toEqual({ scanned: 2, executed: 1, failed: 1, replayed: 2 })

      // 第二轮同时做两件事：精确重试 101，并从严格大于 102 的发现游标读取 103。
      // 旧实现固定 `id >= 101`，会永远只读到 101、102，103 无法进入派发。
      const second = await scanner.tick(options)
      expect(second).toEqual({ scanned: 2, executed: 1, failed: 1, replayed: 2 })
      expect(dispatcher.calls).toEqual(['101', '102', '101', '103'])
    } finally {
      await fixture.dispose()
    }
  })

  test('持续失败的热重试缓存有界，淘汰后由真实未派发行重新发现', async () => {
    const fixture = await openDatabase()
    try {
      for (const id of ['101', '102', '103', '104', '105', '106']) {
        fixture.raw.run(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, received_at, data, rule_dispatched_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [id, '3001', null, '5', `always-fails-${id}`, 'opcua', null, null,
            Date.now(), `{"id":${id}}`],
        )
      }
      const dispatcher = new RecordingDispatcher()
      dispatcher.resultOverride = { scanned: 1, executed: 0, failed: 1 }
      const scanner = new RuleEventReplayScanner(fixture.db, dispatcher as never)
      const options = { lookbackMillis: 60 * 60 * 1000, batchSize: 2, retryCacheSize: 2 }
      const pendingIds = (scanner as unknown as { pendingEventIds: Set<string> }).pendingEventIds

      // 首轮只发现 101、102；后续轮次依次读入其余两批，覆盖溢出和重新发现。
      for (let index = 0; index < 4; index += 1) {
        await scanner.tick(options)
        expect(pendingIds.size).toBeLessThanOrEqual(2)
      }

      // 淘汰只释放内存，数据库中的六行必须保持可恢复状态。
      const pending = fixture.raw.exec(
        'SELECT COUNT(*) FROM iot_observed_event WHERE rule_dispatched_at IS NULL',
      )
      expect(pending[0]?.values[0]?.[0]).toBe(6)

      const calls = dispatcher.batches.flat().map((event) => event.eventId)
      expect(new Set(calls)).toEqual(new Set(['101', '102', '103', '104', '105', '106']))
    } finally {
      await fixture.dispose()
    }
  })
})
