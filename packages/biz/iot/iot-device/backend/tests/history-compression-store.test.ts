import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import type { OrmSession } from '@zjarlin/grm-db/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { jsonTokenText, parseJsonPreservingIntegers, rawJsonNumber } from '@zjarlin/json-kit/shared'
import { mqttEventDataOf, mqttEventSelectionOf, readingOf, type MessageFrame } from '@zjarlin/mqtt-ts/shared'
import { RuntimeTelemetryStore, type OperationDb } from '../runtime/telemetry-store.ts'
import { conditionMatches } from '../runtime/condition-events.ts'
import { readingToSample } from '../runtime/sample-conversion.ts'
import {
  clearObservedEventListeners,
  clearTelemetrySampleListeners,
  subscribeObservedEventCommitted,
  subscribeTelemetrySampleEvents,
  type ObservedEventCommitted,
  type TelemetrySampleEvent,
} from '../runtime/telemetry-event-bus.ts'
import type { AssemblyView, PropertySample } from '../../shared/assembly.ts'

/**
 * 历史压缩接进采集写库路径（`RuntimeTelemetryStore.append`）。
 *
 * 为什么必须有这一层用例：压缩本身（`history-compression.test.ts`）与在线缓冲
 * （`history-compression-buffer.test.ts`）都可能是对的，接进写库路径照样能错 ——
 * 最容易错的两处**都不会报任何异常**：
 *
 * 1. latest 表也跟着压缩了 → 点位实时值「跳着变」，前端看不出是压缩的锅；
 * 2. flush 的尾部点没写进去 → 停机前三分钟的历史静默消失。
 *
 * 两者都只有「跑完数行数」才看得见，所以这里跑真 SQLite（`bun:sqlite` 内存库）。
 */
function memoryDb(
  tenantId: string = '7',
  options: { readonly loseFirstCommitAck?: boolean } = {},
): { db: OperationDb; raw: Database; commits: () => number } {
  const raw = new Database(':memory:')
  raw.run(`CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY,
    source_id INTEGER,
    tenant_id INTEGER,
    kind TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY,
    revision TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
  )`)
  raw.run(`CREATE TABLE iot_aggregate_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sampled_at TIMESTAMP NOT NULL,
    property_id TEXT NOT NULL,
    device_node_id TEXT NOT NULL,
    configuration_revision TEXT NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT,
    source_time TIMESTAMP,
    error TEXT,
    tenant_id INTEGER
  )`)
  raw.run(`CREATE TABLE iot_aggregate_latest (
    property_id TEXT PRIMARY KEY,
    device_node_id TEXT NOT NULL,
    sampled_at TIMESTAMP NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT,
    source_time TIMESTAMP,
    error TEXT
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
  raw.run(`CREATE TABLE iot_connection_collection_state (
    device_node_id TEXT NOT NULL,
    connection_id TEXT NOT NULL,
    configuration_revision TEXT NOT NULL,
    last_attempt_at TIMESTAMP,
    last_success_at TIMESTAMP,
    next_poll_at TIMESTAMP,
    failures INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (device_node_id, connection_id)
  )`)
  raw.run(`CREATE TABLE iot_observed_event (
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
    delivery_key TEXT,
    UNIQUE(device_node_id, delivery_key)
  )`)
  raw.run(
    `INSERT INTO iot_node(id, source_id, tenant_id, kind, archived) VALUES (1, 11, ?, 'DEVICE', 0)`,
    [tenantId],
  )
  raw.run(`INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (1, '5', 1)`)
  let commits = 0
  let firstCommitAckLost = false

  // `OperationDb` 的 `dialect` 是**方法**（`tgm-ext` 的 `Db.dialect()`）；`query()`
  // 回的是 `DbQueryResult`（只有 `rowCount`，没有垫片的 `affected` 别名）。
  const db: OperationDb = {
    dialect: () => 'sqlite',
    query: async <R extends object>(text: string, params: readonly unknown[] = []) => {
      const statement = raw.query(text)
      // `INSERT ... RETURNING` 也要取回生成行，不能只按 SELECT 前缀判断。
      if (/^\s*select/i.test(text) || /\breturning\b/i.test(text)) {
        const rows = statement.all(...(params as never[])) as R[]
        return { rows, rowCount: rows.length }
      }
      const result = statement.run(...(params as never[]))
      return { rows: [] as R[], rowCount: result.changes }
    },
    transaction: async <R>(work: (session: OrmSession) => Promise<R>) => {
      // 回调收到的是 `OrmSession`（`Db['transaction']` 的签名），比本用例用到的多一个
      // `sql`。采集写侧全程只走 `session.query()`，碰 `sql` 就是本用例漏了一条断言，
      // 所以这里给它一个**抛异常**的 getter 而不是 `null` —— 假装有会让漏掉的
      // 语句在真库上才炸。
      const session: OrmSession = {
        query: db.query,
        get sql(): never {
          throw new Error('本用例不碰 ts-grm 客户端：采集写侧只走 session.query()')
        },
      }
      raw.run('BEGIN')
      let committed = false
      try {
        const result = await work(session)
        raw.run('COMMIT')
        committed = true
        commits += 1
        if (options.loseFirstCommitAck === true && !firstCommitAckLost) {
          // 模拟「COMMIT 已在数据库生效，但客户端没收到确认」：真实行已落库，
          // 调用方只看到异常。重试必须靠稳定投递键读回同一行。
          firstCommitAckLost = true
          throw new Error('提交确认丢失')
        }
        return result
      } catch (error) {
        // 提交已生效时不能再 ROLLBACK：SQLite 会直接报「no transaction is active」，
        // 把真实的确认丢失错误覆盖成另一个异常。
        if (!committed) raw.run('ROLLBACK')
        throw error
      }
    },
  } as OperationDb
  return { db, raw, commits: () => commits }
}

/** 一个只有两条点位的装配视图：`flow` 设了 0.5% 精度，`level` 没设。 */
function view(revision = '5'): AssemblyView {
  return {
    nodeId: '1',
    revision,
    configuration: {
      enabled: true,
      connections: [{ id: 'c1', name: 'modbus', enabled: true, intervalMillis: 1_000 }],
      properties: [
        { id: 'p1', key: 'flow', historyPrecision: 0.5 },
        { id: 'p2', key: 'level' },
      ],
      events: [],
    },
  } as unknown as AssemblyView
}

/**
 * 时间基准是**毫秒 epoch**，必须和 `Date.now()` 同量级。
 *
 * `flushExpired()` 拿 `Date.now()` 和采样的 `sourceTimeMillis` 相减来判静默超时。
 * 用例里若把采样时间写成「秒级」或「相对序号」，那个差会是几十年 —— 每一批上来
 * 立刻被判成「静默 5 分钟以上」而强制提交，压缩率直接归零。真实路径下
 * `sample-conversion.ts` 的 `sourceTimeMillis` 来自 `Date.parse()`，也是毫秒 epoch。
 */
// 基准必须贴着「现在」：`flushExpired()` 用的是 `Date.now()`，写死一个未来或
// 过去的时间点都会让差值跨过 5 分钟阈值（未来 → 负差不会触发，但仍不该依赖时钟）。
const BASE = Date.now()

function samples(startIndex: number, count: number): PropertySample[] {
  const out: PropertySample[] = []
  for (let index = startIndex; index < startIndex + count; index += 1) {
    // 严格线性：任意两点连线都恰好命中中间点，压缩率最高、最容易被压成两端点。
    // 时间戳每点间隔 1 秒（仍是毫秒 epoch），远小于 5 分钟静默阈值。
    for (const [propertyId, key] of [['p1', 'flow'], ['p2', 'level']] as const) {
      out.push({
        propertyId,
        key,
        value: index,
        rawValue: index,
        quality: 'OK',
        sourceTimeMillis: BASE + index * 1_000,
      })
    }
  }
  return out
}

const count = (raw: Database, sql: string): number =>
  (raw.query(sql).get() as { n: number }).n

const historyCount = (raw: Database, key: string): number =>
  count(raw, `SELECT COUNT(*) AS n FROM iot_aggregate_telemetry WHERE identifier = '${key}'`)

describe('RuntimeTelemetryStore 历史压缩', () => {
  test('设了精度的点位历史被压缩，没设精度的逐点写', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const target = view()
    const now = Date.now()

    // 分 10 批各 10 个点，模拟 10 个采集周期。
    for (let round = 0; round < 10; round += 1) {
      expect(await store.append(target, 'c1', samples(round * 10, 10), now, 0)).toBe(true)
    }
    expect(await store.appendHistory(target, store.flushHistory(target))).toBe(true)

    // flow：100 点线性 → 只留两端点。
    expect(historyCount(raw, 'flow')).toBe(2)
    // level：没设精度 → 100 点全写。
    expect(historyCount(raw, 'level')).toBe(100)
  })

  test('静默超时的尾部点在 append 里就被补写，不用等任务收尾', async () => {
    // 设备停发后还有最后一个采集周期：那批样本进了缓冲，但缓冲里没有「下一个点」
    // 来触发拟合判定，于是这一段永远不会主动落盘。`flushExpired()` 就是补这条路的。
    //
    // 少了这一步的后果很具体：设备离线前最后一段连续历史在库里可能缺失，
    // 而运维排查「为什么掉的」最想看的正是那段。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const target = view()

    // 第一批：一个点位 5 个线性点，只提交首点，余下 4 点留在缓冲里等待拟合。
    expect(await store.append(target, 'c1', samples(0, 5), Date.now(), 0)).toBe(true)
    expect(historyCount(raw, 'flow')).toBe(1)

    // 把时钟推到静默阈值之后，再跑一批空采样（模拟「连接还在轮询但这次没读到点」）：
    // `flushExpired()` 应把上一批的末尾点补进来。
    const later = Date.now() + 6 * 60 * 1_000
    expect(await store.append(target, 'c1', [], later, 1, undefined, later)).toBe(true)
    expect(historyCount(raw, 'flow')).toBe(2)
  })

  test('MQTT 19 位整数经读数、条件与落库仍是同一个精确值', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const payload = new TextEncoder().encode('{"counter":9007199254740993}')
    const frame: MessageFrame = {
      topic: 'plant/state',
      payload,
      receivedAt: Date.now(),
      retained: false,
    }
    const address = { raw: 'plant/state#/counter', topic: 'plant/state', pointer: '/counter' }
    const reading = readingOf(address, frame, 60_000)
    const point = { id: 'p-counter', key: 'counter', connectionId: 'c1', scale: 2, offset: 1, quadratic: 0 }
    const sample = readingToSample(point, reading)
    const big = '9007199254740993'

    expect(sample.quality).toBe('OK')
    expect(jsonTokenText(sample.value)).toBe('18014398509481987')
    expect(conditionMatches(
      { propertyKey: 'counter', operator: 'EQUAL', value: rawJsonNumber(big) },
      reading.value,
    )).toBe(true)
    expect(conditionMatches(
      { propertyKey: 'counter', operator: 'NOT_EQUAL', value: rawJsonNumber(big) },
      reading.value,
    )).toBe(false)

    const target = {
      ...view(),
      configuration: {
        ...view().configuration,
        properties: [{ ...point, historyPrecision: null }],
      },
    } as AssemblyView
    expect(await store.append(target, 'c1', [sample], Date.now(), 0)).toBe(true)

    const latest = raw.query('SELECT value, raw_value FROM iot_aggregate_latest').get() as {
      value: string
      raw_value: string
    }
    const history = raw.query('SELECT value, raw_value FROM iot_aggregate_telemetry').get() as {
      value: string
      raw_value: string
    }
    expect([latest.value, latest.raw_value]).toEqual(['18014398509481987', big])
    expect([history.value, history.raw_value]).toEqual(['18014398509481987', big])
    // 持久派发头是补扫的恢复源，样本快照也必须保留同一个数字原文；这里若是
    // `JSON.stringify` 的直接结果，补扫恢复的事实已经是舍入后的另一个值。
    const dispatch = raw.query('SELECT samples FROM iot_rule_telemetry_dispatch').get() as { samples: string }
    expect(dispatch.samples).toContain('"value":18014398509481987')
  })

  test('PLC 的 bigint 采样写 history、latest 与派发头时不抛错，并按十进制字符串落库', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const big = 9223372036854775807n
    const target = {
      ...view(),
      configuration: {
        ...view().configuration,
        properties: [{ id: 'p1', key: 'counter' }],
      },
    } as AssemblyView
    const sample: PropertySample = {
      propertyId: 'p1',
      key: 'counter',
      value: big,
      rawValue: big,
      quality: 'OK',
    }

    expect(await store.append(target, 'c1', [sample], Date.now(), 0)).toBe(true)

    const latest = raw.query('SELECT value, raw_value FROM iot_aggregate_latest').get() as {
      value: string
      raw_value: string
    }
    const history = raw.query('SELECT value, raw_value FROM iot_aggregate_telemetry').get() as {
      value: string
      raw_value: string
    }
    expect([latest.value, latest.raw_value]).toEqual(['"9223372036854775807"', '"9223372036854775807"'])
    expect([history.value, history.raw_value]).toEqual(['"9223372036854775807"', '"9223372036854775807"'])
    const dispatch = raw.query('SELECT samples FROM iot_rule_telemetry_dispatch').get() as { samples: string }
    expect(dispatch.samples).toBe('[{"identifier":"counter","value":"9223372036854775807","quality":"OK","sourceTimeMillis":null,"error":null}]')
  })

  test('latest 表按全部采样写，不跟着压缩', async () => {
    // 这条守的是「实时画面不能滞后」。压缩若误伤 latest，前端看到的实时值
    // 会「跳着变」，而服务端日志一片正常 —— 现场最容易被误判成设备的问题。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const target = view()
    const now = Date.now()

    for (let round = 0; round < 10; round += 1) {
      await store.append(target, 'c1', samples(round * 10, 10), now, 0)
    }
    // 两个点位各一行 latest（`property_id` 是主键，后写覆盖前写）。
    expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_aggregate_latest')).toBe(2)
    // 且 latest 里的值是**最后一批**的值（index=99），不是压缩后端点之外的东西。
    const flow = raw.query("SELECT value FROM iot_aggregate_latest WHERE property_id = 'p1'").get() as { value: string }
    expect(JSON.parse(flow.value)).toBe(99)
  })

  test('flushHistory 不写 latest、不改采集状态', async () => {
    // 收尾补数据不该有副作用：若复用 `append()`，会把采集状态改成 ERROR、
    // 把 next_poll_at 推到未知时刻，运维看到「设备刚离线」的假信号。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const target = view()
    const now = Date.now()

    await store.append(target, 'c1', samples(0, 10), now, 0)
    const before = raw.query('SELECT * FROM iot_aggregate_latest ORDER BY property_id').all()
    const stateBefore = raw.query('SELECT * FROM iot_connection_collection_state').all()

    await store.appendHistory(target, store.flushHistory(target))

    expect(raw.query('SELECT * FROM iot_aggregate_latest ORDER BY property_id').all()).toEqual(before)
    expect(raw.query('SELECT * FROM iot_connection_collection_state').all()).toEqual(stateBefore)
  })

  test('改版后 flush 出来的点不写进新版本历史', async () => {
    // 缓冲里残留的尾部点属于**旧版本**。改版后若不校验 revision，
    // 这些点会带着新 revision 编号写进去，看起来像新装配采集到的数据。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const old = view('5')
    const now = Date.now()

    for (let round = 0; round < 3; round += 1) {
      await store.append(old, 'c1', samples(round * 10, 10), now, 0)
    }
    const pending = store.flushHistory(old)
    expect(pending.length).toBeGreaterThan(0)

    // 装配改版：revision 从 5 变成 6。
    raw.run("UPDATE iot_assembly_state SET revision = '6' WHERE owner_id = 1")
    expect(await store.appendHistory(old, pending)).toBe(false)
  })

  test('同名点位跨设备不串味', async () => {
    // 缓冲是单实例跨设备共用的。键少了 `nodeId:` 前缀，A 设备的锚点会被
    // B 设备当成基线，于是 B 的历史被按 A 的曲线压掉 —— 两边的数据都还在，
    // 只是 B 的曲线变成了一条直线，事后无从发现。
    const { db, raw } = memoryDb()
    raw.run("INSERT INTO iot_node(id, source_id, tenant_id, kind, archived) VALUES (2, 22, 7, 'DEVICE', 0)")
    raw.run("INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (2, '5', 1)")
    const store = new RuntimeTelemetryStore(db)
    const now = Date.now()

    const first = view('5')
    const second = { ...view('5'), nodeId: '2' } as AssemblyView
    // 两台设备交替上报，各自独立线性。
    for (let round = 0; round < 5; round += 1) {
      await store.append(first, 'c1', samples(round * 10, 10), now, 0)
      await store.append(second, 'c1', samples(round * 10, 10), now, 0)
    }
    await store.appendHistory(first, store.flushHistory(first))
    await store.appendHistory(second, store.flushHistory(second))

    // 两台设备各自的 flow 都被压成 2 点（互不干扰时都该是 2）。
    const perDevice = raw.query(
      `SELECT device_node_id, COUNT(*) AS n FROM iot_aggregate_telemetry WHERE identifier = 'flow' GROUP BY device_node_id`,
    ).all() as { device_node_id: string; n: number }[]
    expect(perDevice.map((row) => row.n)).toEqual([2, 2])
  })
})

describe('运行时租户文本（19 位精度）', () => {
  test('active() 返回十进制文本租户，不经过 JS number', async () => {
    // 采集任务的租户会一路传到 AssemblyViewService.view()，那里决定设备节点能否
    // 被这条任务看见。19 位租户被 Number() 舍入后，视图会按另一个租户查，
    // 现场表现为「装配明明启用，采集却 0 行返回」。
    const tenant = '2080523674778288136'
    const { db } = memoryDb(tenant)
    const store = new RuntimeTelemetryStore(db)
    const active = await store.active()
    expect(active).toHaveLength(1)
    expect(active[0]?.tenantId).toBe(tenant)
    expect(typeof active[0]?.tenantId).toBe('string')
  })

  test('claimOperations() 返回十进制文本租户，并原样供后续执行', async () => {
    const tenant = '2080523674778288136'
    const { db, raw } = memoryDb(tenant)
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input) VALUES (9, 1, ?, 'r1', '5', 'WRITE', 'flow', 'PENDING', '{"key":"flow","value":1}')`, [tenant])
    const store = new RuntimeTelemetryStore(db)
    const claimed = await store.claimOperations(10)
    expect(claimed).toHaveLength(1)
    expect(claimed[0]?.tenantId).toBe(tenant)
    expect(typeof claimed[0]?.tenantId).toBe('string')
  })

  test('claimOperations() 的 input 保留嵌套 19 位数字原文', async () => {
    const { db, raw } = memoryDb()
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input) VALUES
      (9, 1, 7, 'r-precision', '5', 'WRITE', 'flow', 'PENDING',
       '{"key":"flow","value":{"nested":9223372036854775807}}')`)
    const store = new RuntimeTelemetryStore(db)

    const claimed = await store.claimOperations(10)
    expect(claimed).toHaveLength(1)
    const input = claimed[0]?.input as { readonly value?: { readonly nested?: unknown } } | undefined
    expect(jsonTokenText(input?.value?.nested)).toBe('9223372036854775807')
  })

  test('claimOperation(id) 只领目标行，第二次返回 null（同一指令不重复下发）', async () => {
    const { db, raw } = memoryDb()
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input) VALUES
      (9, 1, 7, 'r-one', '5', 'WRITE', 'flow', 'PENDING', '{"key":"flow","value":1}'),
      (10, 1, 7, 'r-two', '5', 'WRITE', 'flow', 'PENDING', '{"key":"flow","value":2}')`)
    const store = new RuntimeTelemetryStore(db)

    const first = await store.claimOperation('9')
    expect(first?.id).toBe('9')
    expect(first?.tenantId).toBe('7')
    // 领取时生成执行令牌；终态写回带上同一个值才算本次执行者。
    expect(typeof first?.executionToken).toBe('string')
    expect(first?.executionToken.length).toBeGreaterThan(0)
    // 第二条留在 PENDING：按 id 领取不能顺手带走队列里的下一条。
    const states = raw.query(
      'SELECT id, state FROM iot_operation ORDER BY id',
    ).all() as Array<{ id: number; state: string }>
    expect(states).toEqual([
      { id: 9, state: 'RUNNING' },
      { id: 10, state: 'PENDING' },
    ])
    // 已经被领走：再一次认领同一 id 返回 null，调用方退化为等轮询。
    expect(await store.claimOperation('9')).toBeNull()
    expect(await store.claimOperation('404')).toBeNull()
  })

  test('终态必须携带领取令牌；错误令牌与已收口记录都不能被迟到结果覆盖', async () => {
    const { db, raw } = memoryDb()
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      result TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      completed_at TIMESTAMP
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input) VALUES
      (9, 1, 7, 'r-one', '5', 'WRITE', 'flow', 'PENDING', '{"key":"flow","value":1}')`)
    const store = new RuntimeTelemetryStore(db)
    const claimed = await store.claimOperation('9')
    expect(claimed).not.toBeNull()
    if (claimed === null) return

    // 错误令牌不能写终态：否则上一任期迟到的结果会覆盖现任期的判断。
    await expect(store.completeOperation('9', 'SUCCEEDED', { state: 'SUCCEEDED' }, 'other-token'))
      .rejects.toThrow(/执行令牌已失效/)
    const running = raw.query('SELECT state, completed_at FROM iot_operation WHERE id = 9').get() as {
      state: string; completed_at: number | null
    }
    expect(running.state).toBe('RUNNING')
    expect(running.completed_at).toBeNull()

    // 选主换届收口：状态先变成 INTERRUPTED，迟到的成功回写仍必须失败。
    expect(await store.interruptRunning()).toBe(1)
    await expect(store.completeOperation('9', 'SUCCEEDED', { state: 'SUCCEEDED' }, claimed.executionToken))
      .rejects.toThrow(/执行令牌已失效/)
    const interrupted = raw.query('SELECT state, result FROM iot_operation WHERE id = 9').get() as {
      state: string; result: string
    }
    expect(interrupted.state).toBe('INTERRUPTED')
    expect(JSON.parse(interrupted.result)).toMatchObject({ state: 'INTERRUPTED' })
  })

  test('completeOperation() 的 bigint 结果按十进制字符串写入', async () => {
    const { db, raw } = memoryDb()
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      result TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      completed_at TIMESTAMP
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input) VALUES
      (9, 1, 7, 'r-one', '5', 'INVOKE', 'read', 'PENDING', '{}')`)
    const store = new RuntimeTelemetryStore(db)
    const claimed = await store.claimOperation('9')
    expect(claimed).not.toBeNull()
    if (claimed === null) return

    await store.completeOperation('9', 'SUCCEEDED', { outputs: [9223372036854775807n] }, claimed.executionToken)

    const row = raw.query('SELECT result FROM iot_operation WHERE id = 9').get() as { result: string }
    expect(row.result).toBe('{"outputs":["9223372036854775807"]}')
  })

  test('收口不再产生可领取的 PENDING：第二次选主不会重放同一指令', async () => {
    const { db, raw } = memoryDb()
    raw.run(`CREATE TABLE iot_operation (
      id INTEGER PRIMARY KEY,
      device_node_id INTEGER NOT NULL,
      tenant_id INTEGER,
      request_key TEXT NOT NULL,
      configuration_revision TEXT,
      kind TEXT NOT NULL,
      interaction_key TEXT NOT NULL,
      state TEXT NOT NULL,
      input TEXT,
      result TEXT,
      execution_token TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      completed_at TIMESTAMP
    )`)
    raw.run(`INSERT INTO iot_operation(id, device_node_id, tenant_id, request_key, configuration_revision,
      kind, interaction_key, state, input, execution_token) VALUES
      (9, 1, 7, 'r-one', '5', 'WRITE', 'flow', 'RUNNING', '{"key":"flow","value":1}', 'token-old')`)
    const store = new RuntimeTelemetryStore(db)

    expect(await store.interruptRunning()).toBe(1)
    // 收口是幂等的：重复的选主任期不再改已完成行。
    expect(await store.interruptRunning()).toBe(0)
    // 关键判据：队列里不再出现这一条。旧实现这里会得到 PENDING 并被再次下发。
    expect(await store.claimOperations(10)).toEqual([])
    const row = raw.query('SELECT state, completed_at FROM iot_operation WHERE id = 9').get() as {
      state: string; completed_at: number | null
    }
    expect(row.state).toBe('INTERRUPTED')
    expect(row.completed_at).not.toBeNull()
  })
})

describe('遥测落库事件（EVENT 规则触发源）', () => {
  test('append 提交后发一批点位；revision 守卫失败不发', async () => {
    clearTelemetrySampleListeners()
    try {
      const { db, raw } = memoryDb()
      const store = new RuntimeTelemetryStore(db)
      const events: TelemetrySampleEvent[] = []
      const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
      try {
        expect(await store.append(view(), 'c1', samples(0, 1), Date.now(), 0)).toBe(true)
        expect(events).toHaveLength(1)
        expect(events[0]).toMatchObject({ nodeId: '1', deviceId: '', identifiers: ['flow', 'level'] })
        expect(events[0]?.tenantId).toBe('7')
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch')).toBe(1)

        // 视图改版：守卫返回 false，这一批没有落库，也不能触发规则或留下待办头。
        expect(await store.append(view('new-revision'), 'c1', samples(1, 1), Date.now(), 0)).toBe(false)
        expect(events).toHaveLength(1)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch')).toBe(1)
      } finally {
        unsubscribe()
      }
    } finally {
      clearTelemetrySampleListeners()
    }
  })

  test('事件携带 19 位租户十进制文本；停用或归档的守卫失败都不发', async () => {
    // 19 位编号不能在 SQLite 驱动里先读成 JS number：`2080523674778288136`
    // 经 Number 会变成 `2080523674778288000`，规则会按另一个租户去匹配。
    // 事件里的租户只认守卫查询的 `CAST(... AS TEXT)` 结果。
    clearTelemetrySampleListeners()
    try {
      const tenant = '2080523674778288136'
      const { db, raw } = memoryDb(tenant)
      const store = new RuntimeTelemetryStore(db)
      const events: TelemetrySampleEvent[] = []
      const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
      try {
        expect(await store.append(view(), 'c1', samples(0, 1), Date.now(), 0)).toBe(true)
        expect(events).toHaveLength(1)
        expect(events[0]?.tenantId).toBe(tenant)
        expect(typeof events[0]?.tenantId).toBe('string')
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch')).toBe(1)

        // 停用：守卫失败，这批采样没有落库，也不能触发规则或留下待办头。
        raw.run('UPDATE iot_assembly_state SET enabled = 0 WHERE owner_id = 1')
        expect(await store.append(view(), 'c1', samples(1, 1), Date.now(), 0)).toBe(false)
        expect(events).toHaveLength(1)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch')).toBe(1)

        // 归档：同样不能发事件或写派发头。
        raw.run('UPDATE iot_assembly_state SET enabled = 1 WHERE owner_id = 1')
        raw.run('UPDATE iot_node SET archived = 1 WHERE id = 1')
        expect(await store.append(view(), 'c1', samples(2, 1), Date.now(), 0)).toBe(false)
        expect(events).toHaveLength(1)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch')).toBe(1)
      } finally {
        unsubscribe()
      }
    } finally {
      clearTelemetrySampleListeners()
    }
  })

  test('单个监听者抛错不影响其他监听者', async () => {
    clearTelemetrySampleListeners()
    try {
      const seen: string[] = []
      const offBad = subscribeTelemetrySampleEvents(() => { throw new Error('listener failed') })
      const offGood = subscribeTelemetrySampleEvents((event) => seen.push(event.nodeId))
      try {
        const { db } = memoryDb()
        const store = new RuntimeTelemetryStore(db)
        await store.append(view(), 'c1', samples(0, 1), Date.now(), 0)
        expect(seen).toEqual(['1'])
      } finally {
        offBad()
        offGood()
      }
    } finally {
      clearTelemetrySampleListeners()
    }
  })
})

describe('协议原生事件落库（iot_observed_event）', () => {
  test('写入事件保留协议时间、data 与节点租户', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const sourceTimeMillis = BASE + 12_345

    const committed = await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: { Severity: 500, Message: '泵过载' },
      sourceTimeMillis,
      deliveryKey: 'event-tenant',
    })
    expect(committed).toMatchObject({
      nodeId: '1',
      deviceId: '11',
      tenantId: '7',
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis,
      data: { Severity: 500, Message: '泵过载' },
    })
    expect(typeof committed?.eventId).toBe('string')
    expect(committed?.receivedAtMillis).toEqual(expect.any(Number))

    const row = raw.query('SELECT * FROM iot_observed_event').get() as {
      device_node_id: number
      tenant_id: number
      configuration_revision: string
      interaction_key: string
      source: string
      source_time: number
      data: string
    }
    expect(row).toMatchObject({
      device_node_id: 1,
      tenant_id: 7,
      configuration_revision: '5',
      interaction_key: 'alarm',
      source: 'opcua',
      source_time: sourceTimeMillis,
    })
    expect(JSON.parse(row.data)).toEqual({ Severity: 500, Message: '泵过载' })
  })

  test('协议没给事件时间时 source_time 留 NULL，不用接收时间顶替', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)

    const committed = await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: { Severity: 1 },
      deliveryKey: 'event-null-time',
    })
    expect(committed).not.toBeNull()
    expect(committed?.sourceTimeMillis).toBeNull()

    const row = raw.query('SELECT source_time, received_at FROM iot_observed_event').get() as {
      source_time: number | null
      received_at: number
    }
    expect(row.source_time).toBeNull()
    expect(row.received_at).toEqual(expect.any(Number))
  })

  test('改版、停用、归档三种守卫都拒绝事件写入', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const target = view('5')

    raw.run("UPDATE iot_assembly_state SET revision = '6' WHERE owner_id = 1")
    expect(await store.appendObservedEvent(target, {
      key: 'alarm',
      source: 'opcua',
      data: { step: 'revision' },
      deliveryKey: 'event-revision',
    })).toBeNull()

    raw.run("UPDATE iot_assembly_state SET revision = '5', enabled = 0 WHERE owner_id = 1")
    expect(await store.appendObservedEvent(target, {
      key: 'alarm',
      source: 'opcua',
      data: { step: 'disabled' },
      deliveryKey: 'event-disabled',
    })).toBeNull()

    raw.run('UPDATE iot_assembly_state SET enabled = 1 WHERE owner_id = 1')
    raw.run('UPDATE iot_node SET archived = 1 WHERE id = 1')
    expect(await store.appendObservedEvent(target, {
      key: 'alarm',
      source: 'opcua',
      data: { step: 'archived' },
      deliveryKey: 'event-archived',
    })).toBeNull()

    expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_observed_event')).toBe(0)
  })

  test('提交确认丢失后同一投递键重试只保留一行与一个总线事件', async () => {
    // 第一次事务真实 COMMIT 后向调用方抛错，采集 worker 会在同一逻辑事件内重试。
    // 没有稳定投递键时这里会出现两行、规则账本也会把它们当两条事件。
    clearObservedEventListeners()
    try {
      const { db, raw, commits } = memoryDb('7', { loseFirstCommitAck: true })
      const store = new RuntimeTelemetryStore(db)
      const committedEvents: ObservedEventCommitted[] = []
      const off = subscribeObservedEventCommitted((event) => committedEvents.push(event))
      const deliveryKey = 'event-ack-lost'
      try {
        await expect(store.appendObservedEvent(view(), {
          key: 'alarm',
          source: 'opcua',
          data: { Severity: 700, Message: '确认丢失' },
          deliveryKey,
        })).rejects.toThrow('提交确认丢失')
        const retried = await store.appendObservedEvent(view(), {
          key: 'alarm',
          source: 'opcua',
          data: { Severity: 700, Message: '确认丢失' },
          deliveryKey,
        })
        expect(retried).not.toBeNull()
        expect(commits()).toBe(2)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_observed_event')).toBe(1)
        const row = raw.query('SELECT CAST(id AS TEXT) AS id, delivery_key FROM iot_observed_event').get() as {
          id: string
          delivery_key: string
        }
        expect(row.delivery_key).toBe(deliveryKey)
        expect(retried?.eventId).toBe(row.id)
        // 第一次调用没看到提交结果，没有发总线；重试读回既有行后只发一次。
        expect(committedEvents).toHaveLength(1)
        expect(committedEvents[0]?.eventId).toBe(row.id)
      } finally {
        off()
      }
    } finally {
      clearObservedEventListeners()
    }
  })

  test('同设备同投递键冲突时读回既有行，不同设备可复用同一个键', async () => {
    const { db, raw } = memoryDb()
    raw.run("INSERT INTO iot_node(id, source_id, tenant_id, kind, archived) VALUES (2, 22, 7, 'DEVICE', 0)")
    raw.run("INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (2, '5', 1)")
    const store = new RuntimeTelemetryStore(db)
    const deliveryKey = 'same-key'

    const first = await store.appendObservedEvent(view(), {
      key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
    })
    const duplicate = await store.appendObservedEvent(view(), {
      key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
    })
    const other = await store.appendObservedEvent({ ...view(), nodeId: '2' }, {
      key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
    })

    expect(duplicate?.eventId).toBe(first?.eventId)
    expect(other?.eventId).not.toBe(first?.eventId)
    expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_observed_event')).toBe(2)
  })

  test('顺序重放同一投递键只发一次总线，不同设备仍各发一次', async () => {
    // 冲突读回必须返回既有 eventId（调用方要确认落库），但不能再次触发规则。
    // 这儿同时覆盖“第一次插入 + 第二次冲突读回 + 不同设备复用同键”三种路径。
    clearObservedEventListeners()
    try {
      const { db, raw } = memoryDb()
      raw.run("INSERT INTO iot_node(id, source_id, tenant_id, kind, archived) VALUES (2, 22, 7, 'DEVICE', 0)")
      raw.run("INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (2, '5', 1)")
      const store = new RuntimeTelemetryStore(db)
      const committedEvents: ObservedEventCommitted[] = []
      const off = subscribeObservedEventCommitted((event) => committedEvents.push(event))
      try {
        const deliveryKey = 'same-bus-key'
        const first = await store.appendObservedEvent(view(), {
          key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
        })
        const duplicate = await store.appendObservedEvent(view(), {
          key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
        })
        const other = await store.appendObservedEvent({ ...view(), nodeId: '2' }, {
          key: 'alarm', source: 'opcua', data: { sequence: 1 }, deliveryKey,
        })

        expect(duplicate?.eventId).toBe(first?.eventId)
        expect(other?.eventId).not.toBe(first?.eventId)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_observed_event')).toBe(2)
        expect(committedEvents.map((event) => event.eventId))
          .toEqual([first!.eventId, other!.eventId])
      } finally {
        off()
      }
    } finally {
      clearObservedEventListeners()
    }
  })

  test('事件 data 的 19 位整数按原文落库，不因 BigInt 归一复制而舍入', async () => {
    // 两种输入形状都不能丢原文：`parseJsonPreservingNumbers()` 给的是 `JSON.rawJSON`
    // 标记，`parseJsonPreservingIntegers()` 把原文记在原父容器的旁表里。若先把 data
    // 递归复制再序列化，标记会变成普通对象、旁表也会因为父容器身份改变而失效。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const big = '2080523674778288136'

    expect(await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: parseJsonPreservingNumbers(`{"nested":{"id":${big}}}`),
      deliveryKey: 'event-raw-number',
    })).not.toBeNull()
    expect(await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: parseJsonPreservingIntegers(`{"nested":{"id":${big}}}`),
      deliveryKey: 'event-side-table',
    })).not.toBeNull()

    const rows = raw.query('SELECT data FROM iot_observed_event ORDER BY id').all() as { data: string }[]
    expect(rows.map((row) => row.data)).toEqual([
      `{"nested":{"id":${big}}}`,
      `{"nested":{"id":${big}}}`,
    ])
  })

  test('MQTT 实际主题写入 source_channel，并与 source 分开保存', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const channel = 'plant/pump-1/events/alarm'
    const committed = await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'MQTT',
      sourceChannel: channel,
      data: { Message: '过载' },
      deliveryKey: 'event-mqtt-channel',
    })

    expect(committed?.sourceChannel).toBe(channel)
    const row = raw.query('SELECT source, source_channel FROM iot_observed_event').get() as {
      source: string
      source_channel: string | null
    }
    expect(row).toEqual({ source: 'MQTT', source_channel: channel })
  })

  test('MQTT 事件投影后的 19 位整数仍按原文落库', async () => {
    // 覆盖完整的一跳：原始报文 → MQTT 字段投影 → 事件落库。投影会新建父容器，
    // 若旁表没有随字段复制，数据库里就会是 `JSON.parse` 舍入后的另一个数。
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const big = '2080523674778288136'
    const selection = mqttEventSelectionOf('plant/alarm', ['id'])
    const data = mqttEventDataOf(new TextEncoder().encode(`{"id":${big},"other":1}`), selection)

    expect(data).toBeDefined()
    expect(await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'mqtt',
      data,
      deliveryKey: 'event-mqtt',
    })).not.toBeNull()

    const row = raw.query('SELECT data, source_time FROM iot_observed_event').get() as {
      data: string
      source_time: number | null
    }
    expect(row.data).toBe(`{"id":${big}}`)
    // MQTT 报文没有协议事件时间，接收时间不能顶替成 source_time。
    expect(row.source_time).toBeNull()
  })

  test('事件 data 里的 BigInt 仍按十进制字符串写入', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)

    expect(await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: { nested: { id: 2080523674778288136n } },
      deliveryKey: 'event-bigint',
    })).not.toBeNull()

    const row = raw.query('SELECT data FROM iot_observed_event').get() as { data: string }
    expect(row.data).toBe('{"nested":{"id":"2080523674778288136"}}')
  })

  test('事件提交后发总线一条；守卫拒绝不发，监听器抛错不影响已提交结果', async () => {
    clearObservedEventListeners()
    try {
      const { db, raw } = memoryDb()
      const store = new RuntimeTelemetryStore(db)
      const events: ObservedEventCommitted[] = []
      const offBad = subscribeObservedEventCommitted(() => { throw new Error('listener failed') })
      const offGood = subscribeObservedEventCommitted((event) => events.push(event))
      try {
        const committed = await store.appendObservedEvent(view(), {
          key: 'alarm',
          source: 'opcua',
          data: { Severity: 500 },
          deliveryKey: 'event-bus',
        })
        expect(committed).not.toBeNull()
        expect(events).toEqual([committed!])

        // 三种守卫都拒绝写入：没有新行，也不能发出“已提交”事件。
        raw.run("UPDATE iot_assembly_state SET revision = '6' WHERE owner_id = 1")
        expect(await store.appendObservedEvent(view(), {
          key: 'alarm', source: 'opcua', data: { stale: true }, deliveryKey: 'event-stale',
        })).toBeNull()
        raw.run("UPDATE iot_assembly_state SET revision = '5', enabled = 0 WHERE owner_id = 1")
        expect(await store.appendObservedEvent(view(), {
          key: 'alarm', source: 'opcua', data: { disabled: true }, deliveryKey: 'event-bus-disabled',
        })).toBeNull()
        raw.run('UPDATE iot_assembly_state SET enabled = 1 WHERE owner_id = 1')
        raw.run('UPDATE iot_node SET archived = 1 WHERE id = 1')
        expect(await store.appendObservedEvent(view(), {
          key: 'alarm', source: 'opcua', data: { archived: true }, deliveryKey: 'event-bus-archived',
        })).toBeNull()
        expect(events).toHaveLength(1)
        expect(count(raw, 'SELECT COUNT(*) AS n FROM iot_observed_event')).toBe(1)
      } finally {
        offBad()
        offGood()
      }
    } finally {
      clearObservedEventListeners()
    }
  })

  test('事件总线退订后不再收到已提交事件', async () => {
    clearObservedEventListeners()
    try {
      const { db } = memoryDb()
      const store = new RuntimeTelemetryStore(db)
      const seen: string[] = []
      const unsubscribe = subscribeObservedEventCommitted((event) => seen.push(event.eventId))
      unsubscribe()
      expect(await store.appendObservedEvent(view(), {
        key: 'alarm', source: 'opcua', data: { step: 1 }, deliveryKey: 'event-unsubscribe',
      })).not.toBeNull()
      expect(seen).toEqual([])
    } finally {
      clearObservedEventListeners()
    }
  })

  test('PostgreSQL 方言的守卫同时锁住装配状态与设备节点', async () => {
    const { db } = memoryDb()
    const statements: string[] = []
    // 只断言 SQL 形状：真实 PG 并发时序需要独立库与两个事务，本地 SQLite 无法证明。
    // `s` 挡改版，`n` 挡设备归档；缺少 `n` 时触发器更新节点行不会与事件事务互斥。
    const store = new RuntimeTelemetryStore({
      dialect: () => 'postgres',
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async (work) => {
        const session = {
          query: async (text: string) => {
            statements.push(text)
            if (/^\s*SELECT/i.test(text)) {
              return { rows: [{ tenant_id: '7', device_id: '11' }], rowCount: 1 }
            }
            if (/INSERT INTO iot_observed_event/i.test(text)) {
              return { rows: [{ id: '9007199254740993', received_at: '2026-12-06 10:00:00+00' }], rowCount: 1 }
            }
            return { rows: [], rowCount: 1 }
          },
          get sql(): never {
            throw new Error('本用例只检查 SQL 形状')
          },
        } as unknown as OrmSession
        return await work(session)
      },
    } as OperationDb)

    const committed = await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: { Severity: 1 },
      deliveryKey: 'event-pg-lock',
    })
    expect(committed?.eventId).toBe('9007199254740993')
    expect(committed?.tenantId).toBe('7')
    expect(committed?.sourceTimeMillis).toBeNull()
    expect(committed?.receivedAtMillis).toBe(Date.parse('2026-12-06T10:00:00Z'))
    expect(statements[0]).toMatch(/SELECT[\s\S]*FOR UPDATE OF s, n/)
  })

  test('PostgreSQL 方言的 append() / appendHistory() 守卫也同时锁两行', async () => {
    const statements: string[] = []
    const store = new RuntimeTelemetryStore({
      dialect: () => 'postgres',
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async (work) => {
        const session = {
          query: async (text: string) => {
            statements.push(text)
            if (/^\s*SELECT/i.test(text)) {
              return { rows: [{ tenant_id: '7' }], rowCount: 1 }
            }
            return { rows: [], rowCount: 1 }
          },
          get sql(): never {
            throw new Error('本用例只检查 SQL 形状')
          },
        } as unknown as OrmSession
        return await work(session)
      },
    } as OperationDb)

    expect(await store.append(view(), 'c1', samples(0, 1), Date.now(), 0)).toBe(true)
    expect(statements[0]).toMatch(/SELECT[\s\S]*FOR UPDATE OF s, n/)
    statements.length = 0
    expect(await store.appendHistory(view(), samples(0, 1))).toBe(true)
    expect(statements[0]).toMatch(/SELECT[\s\S]*FOR UPDATE OF s, n/)
  })

  test('SQLite 方言的 append() / appendHistory() 仍能正常写入', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    expect(await store.append(view(), 'c1', samples(0, 1), Date.now(), 0)).toBe(true)
    expect(await store.appendHistory(view(), samples(1, 1))).toBe(true)
    expect(historyCount(raw, 'flow')).toBeGreaterThan(0)
  })

  test('SQLite 方言的守卫不带 FOR UPDATE', async () => {
    const { db } = memoryDb()
    const statements: string[] = []
    const store = new RuntimeTelemetryStore({
      dialect: () => 'sqlite',
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async (work) => {
        const session = {
          query: async (text: string) => {
            statements.push(text)
            if (/^\s*SELECT/i.test(text)) {
              return { rows: [{ tenant_id: '7', device_id: '11' }], rowCount: 1 }
            }
            if (/INSERT INTO iot_observed_event/i.test(text)) {
              return { rows: [{ id: '9007199254740993', received_at: 1 }], rowCount: 1 }
            }
            return { rows: [], rowCount: 1 }
          },
          get sql(): never {
            throw new Error('本用例只检查 SQL 形状')
          },
        } as unknown as OrmSession
        return await work(session)
      },
    } as OperationDb)

    expect(await store.appendObservedEvent(view(), {
      key: 'alarm',
      source: 'opcua',
      data: { Severity: 1 },
      deliveryKey: 'event-sqlite-guard',
    })).not.toBeNull()
    expect(statements[0]).not.toMatch(/FOR UPDATE/i)
  })
})
