import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import type { OrmSession } from '@zjarlin/tgm-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { ANONYMOUS_CONTEXT, isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { callRoute } from './support/route-call.ts'
import { listCapabilities } from '@zjarlin/iot-driver-ui/backend'
import { PushIngestionRoutes } from '../controller/push-ingestion-controller.ts'
import { PushIngestionService } from '../runtime/push-ingestion-service.ts'
import { rawSqlOf } from './support/sqlite-raw-db.ts'
import {
  clearTelemetrySampleListeners,
  subscribeTelemetrySampleEvents,
  type TelemetrySampleEvent,
} from '../runtime/telemetry-event-bus.ts'

/**
 * 推送入站落库（`PushIngestionService`）跑真 SQLite。
 *
 * 覆盖的是**写入契约**，不是 HTTP 编码：租户/设备来自绑定，属性标识必须在物模型
 * 里且 `type='1'`，历史表按 `(sampled_at,binding_id,identifier)` 覆盖，latest 只在
 * 时间不倒退时更新。这四点在旧实现里是四条 SQL 判据，少任何一条都会让「同一条
 * 报文重复到达」变成双份历史或 latest 回退。
 */

function memoryDb(): { db: Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'>; raw: Database } {
  const raw = new Database(':memory:')
  const rawSql = rawSqlOf(raw)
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
  const db: Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'> = {
    dialect: () => 'sqlite',
    client: () => ({ rawSql }),
    query: async <R extends object>(text: string, params: readonly unknown[] = []) => {
      if (/^\s*select/i.test(text) || /\breturning\b/i.test(text)) {
        const rows = raw.query(text).all(...(params as never[])) as R[]
        return { rows, rowCount: rows.length }
      }
      const result = raw.query(text).run(...(params as never[]))
      return { rows: [] as R[], rowCount: result.changes }
    },
    transaction: async <R>(work: (session: OrmSession) => Promise<R>) => {
      const session: OrmSession = { query: db.query, sql: { rawSql } as never }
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
  } as Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'>
  return { db, raw }
}

const MAPPING = JSON.stringify({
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

function seed(raw: Database, options: {
  readonly driverConfiguration?: string
  readonly bindingCapability?: string | null
} = {}): void {
  raw.run("INSERT INTO iot_device(id, device_key, tenant_id) VALUES (11, 'device-1', 7)")
  raw.run(`CREATE TABLE IF NOT EXISTS iot_node (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_type TEXT, source_id INTEGER,
    tenant_id INTEGER, archived INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run("INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id) VALUES (51, 'DEVICE', 'iot_device', 11, 7)")
  raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, tenant_id, configuration)
    VALUES (21, 11, 99, ?)`, [options.driverConfiguration ?? JSON.stringify({ transport: 'MQTT', endpoint: 'mqtt:tcp://broker:1883' })])
  raw.run(`INSERT INTO iot_thing_binding(id, owner_node_id, thing_model_id, connection_binding_id, capability_key, configuration)
    VALUES (31, 11, 41, 21, ?, ?)`, [options.bindingCapability ?? null, MAPPING])
  raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (41, 'property-05', '1')")
  // 事件标识不能被当属性写入。
  raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (42, 'alarm', '3')")
}

const WOT_IDENTIFIERS = ['pressure', 'filter.primary.flow', 'archived', 'alarm', 'other', 'pressure']

function seedWoT(raw: Database): void {
  seed(raw)
  raw.exec(`
    CREATE TABLE base_node_relation(from_node_id INTEGER, to_node_id INTEGER, relation TEXT);
    CREATE TABLE iot_component_instance(id INTEGER PRIMARY KEY, component_key TEXT, instance_key TEXT);
    CREATE TABLE iot_interaction_instance(id INTEGER PRIMARY KEY REFERENCES iot_node(id), identifier TEXT NOT NULL);
    CREATE TABLE iot_assembly_state(owner_id INTEGER PRIMARY KEY REFERENCES iot_node(id), revision INTEGER NOT NULL);
    CREATE TABLE iot_aggregate_telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sampled_at TIMESTAMP NOT NULL, property_id INTEGER NOT NULL REFERENCES iot_interaction_instance(id),
      device_node_id INTEGER NOT NULL REFERENCES iot_node(id), tenant_id INTEGER,
      configuration_revision TEXT NOT NULL, identifier TEXT NOT NULL, value TEXT, raw_value TEXT,
      quality TEXT NOT NULL, source_time TIMESTAMP, error TEXT, provenance TEXT
    );
    CREATE TABLE iot_aggregate_latest (
      property_id INTEGER PRIMARY KEY REFERENCES iot_interaction_instance(id),
      device_node_id INTEGER NOT NULL REFERENCES iot_node(id), sampled_at TIMESTAMP NOT NULL,
      identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT NOT NULL, source_time TIMESTAMP, error TEXT
    );
    INSERT INTO iot_node(id,kind,source_type,source_id,archived) VALUES
      (50,'PRODUCT','iot_product',11,0),
      (61,'PROPERTY',NULL,NULL,0),(62,'PROPERTY',NULL,NULL,0),
      (63,'PROPERTY',NULL,NULL,1),(64,'EVENT',NULL,NULL,0),(65,'PROPERTY',NULL,NULL,0);
    INSERT INTO base_node_relation VALUES
      (51,61,'PROPERTY'),(51,52,'COMPONENT'),(52,62,'PROPERTY'),
      (51,63,'PROPERTY'),(51,64,'EVENT'),(50,65,'PROPERTY');
    INSERT INTO iot_component_instance VALUES (52,'filter','primary');
    INSERT INTO iot_interaction_instance VALUES
      (61,'pressure'),(62,'flow'),(63,'archived'),(64,'alarm'),(65,'other');
    UPDATE iot_node SET tenant_id = 2080523674778288136 WHERE id = 51;
    INSERT INTO iot_assembly_state(owner_id,revision) VALUES (51,2080523674778288137);
  `)
  const mapping = {
    ...JSON.parse(MAPPING),
    sourceNodeKey: 'meter-1',
    thingIdentifier: 'pressure',
    mappings: WOT_IDENTIFIERS.map((identifier, index) => ({
      indexMin: index, indexMax: index, identifier, identifierPrefix: '',
      sourceNodeKey: index === 5 ? 'second-meter' : 'meter-1', valuePath: '$.value',
    })),
  }
  raw.run('UPDATE iot_thing_binding SET thing_model_id = 0, configuration = ? WHERE id = 31', [JSON.stringify(mapping)])
}

const PAYLOAD = JSON.stringify({ ts: 1_724_428_800_000, points: [{ source: 'point005', value: 12.5 }] })

/** 接入配置归连接，属性映射归绑定。报文来源正好匹配另一个租户的真实设备键。 */
function configureGateway(raw: Database, capability: string, sourceNodeKey: string, thingIdentifier?: string) {
  const config = listCapabilities().find((item) => item.capabilityKey === capability)?.defaultConfig
  if (!config) throw new Error(`网关缺省配置不存在: ${capability}`)
  raw.run('INSERT INTO iot_device(id, device_key, tenant_id) VALUES (12, ?, 777)', [sourceNodeKey])
  raw.run("INSERT INTO iot_node(id,kind,source_type,source_id,tenant_id) VALUES (112,'DEVICE','iot_device',12,777)")
  raw.run('UPDATE iot_driver_binding SET capability_key = ?, configuration = ? WHERE id = 21', [capability, JSON.stringify(config)])
  raw.run('UPDATE iot_thing_binding SET configuration = ? WHERE id = 31', [JSON.stringify({ sourceNodeKey, thingIdentifier })])
}

function expectGatewayAudit(raw: Database, events: readonly TelemetrySampleEvent[], tenantId: number, identifier: string, value: unknown, sourceTime: number) {
  for (const table of ['iot_telemetry', 'iot_telemetry_latest']) {
    const rows = raw.query(`SELECT binding_id, device_id, tenant_id, identifier, value, raw_value, sampled_at FROM ${table}`).values()
    expect(rows).toEqual([[21, 11, tenantId, identifier, JSON.stringify(value), JSON.stringify(value), sourceTime]])
  }
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    nodeId: '51', deviceId: '11', tenantId: String(tenantId), identifiers: [identifier],
    samples: [{ identifier, value, quality: 'OK', sourceTimeMillis: sourceTime }],
  })
}

function expectNoTelemetry(raw: Database, events: readonly TelemetrySampleEvent[]) {
  for (const table of ['iot_telemetry', 'iot_telemetry_latest', 'iot_aggregate_telemetry', 'iot_aggregate_latest']) {
    expect(raw.query(`SELECT COUNT(*) FROM ${table}`).values()).toEqual([[0]])
  }
  expect(events).toHaveLength(0)
}

describe('PushIngestionService 落库', () => {
  test('提交后只派发推进 latest 的样本，节点与设备编号保持原口径', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      await service.ingestConnection('21', 'topic', PAYLOAD)
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        nodeId: '51',
        deviceId: '11',
        tenantId: '99',
        identifiers: ['property-05'],
        samples: [{
          identifier: 'property-05',
          value: 12.5,
          quality: 'OK',
          sourceTimeMillis: 1_724_428_800_000,
          error: null,
        }],
        atMillis: expect.any(Number),
      })
      // 实时总线带持久派发头编号；补扫与实时派发对同一批次使用同一个编号。
      expect(events[0]?.dispatchId).toMatch(/^\d+$/)

      // 同一时间戳重放不会推进 latest，因此不能再触发一遍同一批规则。
      await service.ingestConnection('21', 'topic', PAYLOAD)
      expect(events).toHaveLength(1)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('设备图节点缺失时仍写遥测，只是不派发无法定位设备的事件', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('DELETE FROM iot_node')
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      expect((await service.ingestConnection('21', 'topic', PAYLOAD)).accepted).toBe(1)
      // 旧设备可能尚未补图节点。接入数据不能因此整帧失败；没有节点时只跳过规则派发。
      expect(events).toHaveLength(0)
      expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('更旧的样本只追加历史，不推进 latest，也不发规则事件', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      await service.ingestConnection('21', 'topic', PAYLOAD)
      const older = JSON.stringify({ ts: 1_724_428_700_000, points: [{ source: 'point005', value: 9 }] })
      await service.ingestConnection('21', 'topic', older)
      // 基线成功样本已经派发一次；更旧样本只写历史，不再派发。
      expect(events).toHaveLength(1)
      expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(2)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('按绑定写历史与 latest，租户取绑定表的配置归属（MQTT 路径）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const result = await service.ingestConnection('21', 'devices/11/report', PAYLOAD)
    expect(result).toMatchObject({ accepted: 1, ignored: 0 })
    expect(result.events[0]).toMatchObject({
      eventType: 'PROPERTY_REPORTED',
      thingIdentifier: 'property-05',
      accepted: true,
    })

    const history = raw.query('SELECT * FROM iot_telemetry').all() as Record<string, unknown>[]
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      binding_id: 21,
      device_id: 11,
      tenant_id: 99,
      identifier: 'property-05',
      quality: 'OK',
      value: '12.5',
    })

    const latest = raw.query('SELECT * FROM iot_telemetry_latest').all() as Record<string, unknown>[]
    expect(latest).toHaveLength(1)
    expect(latest[0]?.identifier).toBe('property-05')
  })

  test('同 (sampled_at,binding_id,identifier) 覆盖而不是插入两份', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry_latest').get() as { n: number }).n).toBe(1)
  })

  test('latest 不被更旧的设备时间覆盖', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    const older = JSON.stringify({ ts: 1_724_428_700_000, points: [{ source: 'point005', value: 9 }] })
    await service.ingestConnection('21', 'topic', older)

    const latest = raw.query('SELECT value FROM iot_telemetry_latest').get() as { value: string }
    expect(JSON.parse(latest.value)).toBe(12.5)
    // 历史仍然按两条不同时间各写一行（历史只追加）。
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(2)
  })

  test('属性值里的 19 位整数按 JSON 数字原文落库（历史与 latest 都不舍入）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":2080523674778288136}]}'
    const result = await service.ingestConnection('21', 'topic', payload)
    expect(result.accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('2080523674778288136')
    const latest = raw.query('SELECT value FROM iot_telemetry_latest').get() as { value: string }
    expect(latest.value).toBe('2080523674778288136')
  })

  test('属性值里的嵌套对象与数组同样保留 19 位整数原文', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":{"serial":2080523674778288136,"samples":[2080523674778288136]}}]}'
    expect((await service.ingestConnection('21', 'topic', payload)).accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('{"serial":2080523674778288136,"samples":[2080523674778288136]}')
  })

  test('属性值里的 20.0 按 Jackson Double 写法落库（不丢小数位）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":20.0}]}'
    expect((await service.ingestConnection('21', 'topic', payload)).accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('20.0')
  })

  test('属性不属于物模型时拒绝且不写库', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (43, 'property-07', '1')")
    const service = new PushIngestionService(db)
    const payload = JSON.stringify({ ts: 1, points: [{ source: 'point007', value: 1 }] })
    const result = await service.ingestConnection('21', 'topic', payload)
    expect(result.accepted).toBe(0)
    expect(result.events[0]?.reason).toBe('属性不属于绑定物模型')
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)
  })

  test('WoT 绑定以 owner 本体和组件属性做白名单，跳过的来源也计入 ignored', async () => {
    const { db, raw } = memoryDb()
    try {
      seedWoT(raw)
      const payload = JSON.stringify({ ts: 1000, points: WOT_IDENTIFIERS.map((_, index) => ({ source: `p${index}`, value: index })) })
      const result = await new PushIngestionService(db).ingestConnection('21', 'topic', payload, 'TEXT', {}, 2000)
      expect([result.accepted, result.ignored]).toEqual([2, 4])
      expect(result.events.map((event) => [event.thingIdentifier, event.accepted])).toEqual([
        ['pressure', true], ['filter.primary.flow', true], ['archived', false], ['alarm', false], ['other', false],
      ])
      expect(raw.query('SELECT identifier, value FROM iot_telemetry ORDER BY identifier').all()).toEqual([
        { identifier: 'filter.primary.flow', value: '1' }, { identifier: 'pressure', value: '0' },
      ])
      expect(raw.query(`SELECT property_id, device_node_id, sampled_at, source_time, identifier, value, raw_value,
        CAST(tenant_id AS TEXT), configuration_revision, quality, error FROM iot_aggregate_telemetry ORDER BY property_id`).values()).toEqual([
        [61, 51, 2000, 1000, 'pressure', '0', '0', '2080523674778288136', '2080523674778288137', 'OK', null],
        [62, 51, 2000, 1000, 'filter.primary.flow', '1', '1', '2080523674778288136', '2080523674778288137', 'OK', null],
      ])
      expect(raw.query(`SELECT property_id, device_node_id, sampled_at, source_time, identifier, value, raw_value,
        quality, error FROM iot_aggregate_latest ORDER BY property_id`).values()).toEqual([
        [61, 51, 2000, 1000, 'pressure', '0', '0', 'OK', null],
        [62, 51, 2000, 1000, 'filter.primary.flow', '1', '1', 'OK', null],
      ])
      // 同业务编号优先取设备。设备没有图节点时才从产品白名单取属性。
      raw.run('UPDATE iot_node SET archived = 1 WHERE id = 51')
      const product = await new PushIngestionService(db).ingestConnection('21', 'topic', payload)
      expect(product.events.filter((event) => event.accepted).map((event) => event.thingIdentifier)).toEqual(['other'])
      expect(raw.query(`SELECT property_id, device_node_id, configuration_revision, tenant_id
        FROM iot_aggregate_telemetry WHERE identifier = 'other'`).values()).toEqual([[65, 50, '0', null]])
    } finally {
      raw.close()
    }
  })

  test('WoT 帧可重放，聚合 latest 取接收顺序，审计 latest 取设备时间', async () => {
    const { db, raw } = memoryDb()
    try {
      seedWoT(raw)
      const service = new PushIngestionService(db)
      const payload = '{"ts":1000,"points":[{"source":"p0","value":1},{"source":"p0","value":2080523674778288136}]}'
      await service.ingestConnection('21', 'topic', payload, 'TEXT', {}, 2000)
      expect(raw.query('SELECT value FROM iot_aggregate_latest').values()).toEqual([['2080523674778288136']])
      const sameMillisecond = '{"ts":1100,"points":[{"source":"p0","value":2}]}'
      await service.ingestConnection('21', 'topic', sameMillisecond, 'TEXT', {}, 2000)
      await new PushIngestionService(db).ingestConnection('21', 'topic', payload, 'TEXT', {}, 2000)
      const earlierReceipt = '{"ts":1200,"points":[{"source":"p0","value":3}]}'
      await service.ingestConnection('21', 'topic', earlierReceipt, 'TEXT', {}, 1800)

      expect(raw.query(`SELECT sampled_at, source_time, value, raw_value FROM iot_aggregate_telemetry
        WHERE property_id = 61 ORDER BY id`).values()).toEqual([
        [2000, 1000, '1', '1'],
        [2000, 1000, '2080523674778288136', '2080523674778288136'],
        [2000, 1100, '2', '2'],
        [1800, 1200, '3', '3'],
      ])
      expect(raw.query(`SELECT sampled_at, source_time, value FROM iot_aggregate_latest`).values())
        .toEqual([[2000, 1100, '2']])
      expect(raw.query(`SELECT sampled_at, binding_id, tenant_id, device_id, value
        FROM iot_telemetry ORDER BY sampled_at`).values()).toEqual([
        [1000, 21, 99, 11, '2080523674778288136'], [1100, 21, 99, 11, '2'], [1200, 21, 99, 11, '3'],
      ])
      expect(raw.query('SELECT sampled_at, tenant_id, device_id, value FROM iot_telemetry_latest').values())
        .toEqual([[1200, 99, 11, '3']])
    } finally {
      raw.close()
    }
  })

  test('WoT 帧的第二个属性写入失败时，两个属性的四张遥测表一起回滚', async () => {
    const { db, raw } = memoryDb()
    try {
      seedWoT(raw)
      raw.run(`CREATE TRIGGER abort_component BEFORE INSERT ON iot_aggregate_latest WHEN NEW.property_id = 62
        BEGIN SELECT RAISE(ABORT, '拒写组件属性'); END`)
      const payload = '{"ts":1000,"points":[{"source":"p0","value":1},{"source":"p1","value":2}]}'
      const service = new PushIngestionService(db)
      await expect(service.ingestConnection('21', 'topic', payload, 'TEXT', {}, 2000)).rejects.toThrow('拒写组件属性')
      for (const table of ['iot_aggregate_telemetry', 'iot_aggregate_latest', 'iot_telemetry', 'iot_telemetry_latest']) {
        expect(raw.query(`SELECT count(*) FROM ${table}`).values()).toEqual([[0]])
      }
    } finally {
      raw.close()
    }
  })

  test('WoT 聚合区分缺失值和显式 JSON null，负设备时间归零', async () => {
    const { db, raw } = memoryDb()
    try {
      seedWoT(raw)
      const service = new PushIngestionService(db)
      const payload = '{"ts":-1,"points":[{"source":"p0"},{"source":"p1","value":null}]}'
      await service.ingestConnection('21', 'topic', payload, 'TEXT', {}, 2000)
      expect(raw.query('SELECT source_time, value, raw_value FROM iot_aggregate_telemetry ORDER BY property_id')
        .values()).toEqual([[0, null, null], [0, 'null', 'null']])
      expect(raw.query('SELECT source_time, value, raw_value FROM iot_aggregate_latest ORDER BY property_id')
        .values()).toEqual([[0, null, null], [0, 'null', 'null']])
    } finally {
      raw.close()
    }
  })

  test('四信 HTTP 上报按绑定来源过滤，历史、最新值和规则事件归当前设备', async () => {
    const { db, raw } = memoryDb()
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
    try {
      seed(raw, { bindingCapability: 'SIXIN_WG' })
      configureGateway(raw, 'SIXIN_WG', 'JXG9')
      raw.run("UPDATE iot_thing_model SET identifier = 'YX36' WHERE id = 41")
      const path = '/iot/thing-ingestion/ingest'
      const routes = new PushIngestionRoutes(new PushIngestionService(db))
      const result = await callRoute(routes.routeApp, {
        method: 'POST',
        path,
        context: ANONYMOUS_CONTEXT,
        body: {
          sourceNodeKey: 'device-1', channel: '/GW/user/get',
          payload: '{"ctime":"2026/08/24 16:00:00","subdev":{"A":{"data":{"YX36":1,"YC2":12.5}}}}',
        },
      })
      expect(result).toEqual({
        accepted: 1, ignored: 1, events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'YX36', accepted: true }],
      })
      expectGatewayAudit(raw, events, 7, 'YX36', 1, Date.UTC(2026, 7, 24, 8))
    } finally {
      unsubscribe()
      raw.close()
    }
  })

  test('讯饶连接入站按来源与属性过滤，旧审计及规则走绑定归属，WoT 聚合走绑定图节点', async () => {
    const { db, raw } = memoryDb()
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
    try {
      seedWoT(raw)
      configureGateway(raw, 'XUNRAO_WG1', 'child-1', 'pressure')
      const payload = JSON.stringify({ ts: 100, devs: [
        { dev: 'child-1', d: [{ m: 'pressure', v: '12.34567' }, { m: 'filter.primary.flow', v: '2' }] },
        { dev: 'another-source', d: [{ m: 'pressure', v: '3' }] },
      ] })
      const service = new PushIngestionService(db)
      const result = await service.ingestConnection('21', '/GW/user/get', payload, 'TEXT', {}, 120_000)
      expect(result).toEqual({
        accepted: 1, ignored: 2, events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'pressure', accepted: true }],
      })
      expectGatewayAudit(raw, events, 99, 'pressure', '12.346', 100_000)
      expect(raw.query('SELECT device_node_id, property_id, CAST(tenant_id AS TEXT), sampled_at, source_time FROM iot_aggregate_telemetry').values())
        .toEqual([[51, 61, '2080523674778288136', 120_000, 100_000]])
      expect(raw.query('SELECT device_node_id, property_id, value FROM iot_aggregate_latest').values())
        .toEqual([[51, 61, '"12.346"']])
    } finally {
      unsubscribe()
      raw.close()
    }
  })

  test('网关绑定设备图节点已归档时，同编号产品的同名属性不能接收入站数据', async () => {
    const { db, raw } = memoryDb()
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
    try {
      seedWoT(raw)
      configureGateway(raw, 'XUNRAO_WG1', 'child-1', 'pressure')
      raw.exec(`
        UPDATE iot_node SET archived = 1 WHERE id = 51;
        UPDATE iot_node SET tenant_id = 888 WHERE id = 50;
        UPDATE iot_interaction_instance SET identifier = 'pressure' WHERE id = 65;
      `)
      const payload = '{"ts":100,"devs":[{"dev":"child-1","d":[{"m":"pressure","v":1}]}]}'
      const result = await new PushIngestionService(db).ingestConnection('21', 'topic', payload)
      expect(result).toEqual({
        accepted: 0, ignored: 1,
        events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'pressure', accepted: false, reason: '属性不属于绑定物模型' }],
      })
      expectNoTelemetry(raw, events)
    } finally {
      unsubscribe()
      raw.close()
    }
  })

  test('网关整包透传将多个来源的白名单属性写到同一绑定设备', async () => {
    const { db, raw } = memoryDb()
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
    try {
      seedWoT(raw)
      configureGateway(raw, 'XUNRAO_WG1', 'child-1')
      raw.exec(`
        INSERT INTO iot_device(id,device_key,tenant_id) VALUES (13,'child-2',888);
        INSERT INTO iot_node(id,kind,source_type,source_id,tenant_id) VALUES (113,'DEVICE','iot_device',13,888);
        UPDATE iot_thing_binding SET configuration = '{"mappingMode":"passthrough"}' WHERE id = 31;
      `)
      const payload = JSON.stringify({ devs: [
        { dev: 'child-1', d: [{ m: 'pressure', v: 1 }] },
        { dev: 'child-2', d: [{ m: 'filter.primary.flow', v: 2 }, { m: 'unmapped', v: 3 }] },
      ] })
      const result = await new PushIngestionService(db).ingestConnection('21', 'topic', payload, 'TEXT', {}, 120_000)
      expect([result.accepted, result.ignored]).toEqual([2, 1])
      expect(result.events[2]).toMatchObject({ thingIdentifier: 'unmapped', accepted: false, reason: '属性不属于绑定物模型' })
      for (const table of ['iot_telemetry', 'iot_telemetry_latest']) {
        expect(raw.query(`SELECT device_id,tenant_id,identifier,value,sampled_at FROM ${table} ORDER BY identifier`).values())
          .toEqual([[11, 99, 'filter.primary.flow', '"2.000"', 120_000], [11, 99, 'pressure', '"1.000"', 120_000]])
      }
      expect(raw.query('SELECT device_node_id,property_id,CAST(tenant_id AS TEXT) FROM iot_aggregate_telemetry ORDER BY property_id').values())
        .toEqual([[51, 61, '2080523674778288136'], [51, 62, '2080523674778288136']])
      expect(raw.query('SELECT device_node_id,property_id FROM iot_aggregate_latest ORDER BY property_id').values()).toEqual([[51, 61], [51, 62]])
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ deviceId: '11', nodeId: '51', tenantId: '99', identifiers: ['pressure', 'filter.primary.flow'] })
    } finally {
      unsubscribe()
      raw.close()
    }
  })

  test('绑定停用/不存在时明确报错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('UPDATE iot_driver_binding SET status = 0 WHERE id = 21')
    const service = new PushIngestionService(db)
    await expect(service.ingestConnection('21', 'topic', PAYLOAD))
      .rejects.toThrow('连接绑定不存在或已停用')
  })

  test('HTTP 入站按设备键找到绑定，租户取 iot_node（旧 JVM tenantOf）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const result = await service.ingest({
      sourceNodeKey: 'device-1',
      channel: 'devices/11/report',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })
    expect(result.accepted).toBe(1)
    const history = raw.query('SELECT tenant_id FROM iot_telemetry').get() as { tenant_id: number }
    expect(history.tenant_id).toBe(7)
  })

  test('MQTT 入站把 19 位绑定租户原样写入历史与 latest', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const tenant = '2080523674778288136'
    raw.run('UPDATE iot_driver_binding SET tenant_id = ? WHERE id = 21', [tenant])
    const service = new PushIngestionService(db)
    expect((await service.ingestConnection('21', 'topic', PAYLOAD)).accepted).toBe(1)

    const history = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry').get() as {
      tenant_id: string
    }
    expect(history.tenant_id).toBe(tenant)
    const latest = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry_latest').get() as {
      tenant_id: string
    }
    expect(latest.tenant_id).toBe(tenant)
  })

  test('HTTP 入站把 19 位设备节点租户原样写入，不降级成 NULL', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const tenant = '2080523674778288136'
    raw.run('UPDATE iot_node SET tenant_id = ? WHERE id = 51', [tenant])
    const service = new PushIngestionService(db)
    expect((await service.ingest({
      sourceNodeKey: 'device-1',
      channel: 'devices/11/report',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })).accepted).toBe(1)

    const history = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry').get() as {
      tenant_id: string
    }
    expect(history.tenant_id).toBe(tenant)
    const latest = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry_latest').get() as {
      tenant_id: string
    }
    expect(latest.tenant_id).toBe(tenant)
  })

  test('HTTP 入站找不到设备时明确报错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await expect(service.ingest({
      sourceNodeKey: 'missing',
      channel: 'topic',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })).rejects.toThrow('未找到上报设备: missing')
  })

  test('设备没有任何启用映射时报错（与旧 JVM 一致）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('UPDATE iot_thing_binding SET deleted = 1 WHERE id = 31')
    const service = new PushIngestionService(db)
    await expect(service.ingestConnection('21', 'topic', PAYLOAD))
      .rejects.toThrow('设备尚未配置可用的物模型接入映射')
  })
})

describe('推送入站错误语义（对齐 Kotlin StatusPages）', () => {
  /** 旧 JVM 里这些 RuntimeException 都是 `IllegalArgumentException` → HTTP 200 + code 400。 */
  async function validationErrorOf(run: Promise<unknown>): Promise<{ kind: string; status: number; message: string }> {
    const caught = await run.catch((error: unknown) => error)
    if (!isPlatformError(caught)) throw new Error(`期待平台业务错误，实际是：${String(caught)}`)
    return { kind: caught.kind, status: caught.status, message: caught.message }
  }

  test('找不到设备 → validation/400，而不是 500', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    expect(await validationErrorOf(service.ingest({
      sourceNodeKey: 'missing',
      channel: 'topic',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    }))).toEqual({ kind: 'validation', status: 400, message: '未找到上报设备: missing' })
  })

  test('绑定不存在 / 没有映射 → validation/400', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('999', 'topic', PAYLOAD))).message)
      .toBe('连接绑定不存在或已停用: 999')

    raw.run('UPDATE iot_thing_binding SET status = 0 WHERE id = 31')
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('设备尚未配置可用的物模型接入映射')
  })

  test('报文不是合法 JSON / 绑定配置损坏 → 普通错误（500），不能伪装成用户输入错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const malformed = await service.ingestConnection('21', 'topic', '{not json')
      .catch((error: unknown) => error)
    expect(isPlatformError(malformed)).toBe(false)
    expect((malformed as Error).message).toBe('遥测报文不是有效 JSON')

    raw.run("UPDATE iot_thing_binding SET configuration = 'null' WHERE id = 31")
    const brokenConfig = await service.ingestConnection('21', 'topic', PAYLOAD)
      .catch((error: unknown) => error)
    expect(isPlatformError(brokenConfig)).toBe(false)
    expect((brokenConfig as Error).message).toBe('绑定配置不是合法的 JSON 对象')
  })

  test('记录路径不是数组 / 编码非法 / 时间字段溢出 → validation/400', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)

    expect((await validationErrorOf(service.ingestConnection('21', 'topic', JSON.stringify({ points: {} })))).message)
      .toBe('遥测记录路径不是数组: $.points[*]')

    expect((await validationErrorOf(service.ingestConnection('21', 'topic', 'abc', 'HEX'))).message)
      .toBe('HEX 报文长度必须为偶数')

    const overflow = JSON.stringify({ ts: '99999999999999999999', points: [] })
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', overflow))).message)
      .toBe('时间字段超出安全整数范围: 99999999999999999999')
  })

  test('网关时间超出可写范围时返回 400，四表和规则均未产生样本', async () => {
    const { db, raw } = memoryDb()
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((event) => events.push(event))
    try {
      seedWoT(raw)
      configureGateway(raw, 'XUNRAO_WG1', 'child-1', 'pressure')
      raw.run("UPDATE iot_driver_binding SET configuration = json_set(configuration,'$.timestampUnit','MILLIS') WHERE id = 21")
      const service = new PushIngestionService(db)
      const payload = '{"ts":2121000000000000009,"devs":[{"dev":"child-1","d":[{"m":"pressure","v":1}]}]}'
      expect(await validationErrorOf(service.ingestConnection('21', 'topic', payload))).toEqual({
        kind: 'validation', status: 400, message: '设备时间超出可存储的毫秒范围: 2121000000000000009',
      })
      expectNoTelemetry(raw, events)
      const negative = '{"ts":-1,"devs":[{"dev":"child-1","d":[{"m":"pressure","v":1}]}]}'
      await service.ingestConnection('21', 'topic', negative)
      expectGatewayAudit(raw, events, 99, 'pressure', '1.000', 0)
    } finally {
      unsubscribe()
      raw.close()
    }
  })

  test('绑定配置缺 mappings 且没有单属性模式 → validation/400，而不是静默接受 0 条', async () => {
    /**
     * 冻结 Kotlin 的 `JsonTelemetryMapper.readConfig()` 把缺失的 `mappings` 作为
     * `IllegalArgumentException` 抛出 → 业务 400。入站侧如果静默返回 0 条，网关会收到
     * 「accepted=0」而没有任何错误提示，现场表现为「数据永远不进库、日志也干净」。
     */
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run(`UPDATE iot_thing_binding SET configuration = ? WHERE id = 31`, [JSON.stringify({
      recordsPath: '$.points[*]',
      sourcePath: '$.source',
      sourceNumberPattern: '\\D*(\\d+)',
    })])
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('物模型接入配置缺少 mappings')
  })

  test('能力键不在目录里 / 方向不支持 → 400；S7 已实现解码，不再报迁移缺口', async () => {
    const { db, raw } = memoryDb()
    seed(raw, { bindingCapability: 'NOT_A_DRIVER' })
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('专有编解码能力不存在: NOT_A_DRIVER')

    raw.run("UPDATE iot_thing_binding SET capability_key = 'SIXIN_WG_DIANLI' WHERE id = 31")
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('专有编解码能力不支持解码: SIXIN_WG_DIANLI')
    // S7 与 Kotlin 一样把轮询结果按顶层键解成属性；PAYLOAD 的 `ts` / `points`
    // 不在绑定物模型里，所以结果是「忽略」而不是「未迁移」的 500。
    raw.run("UPDATE iot_thing_binding SET capability_key = 'S7' WHERE id = 31")
    expect((await service.ingestConnection('21', 'topic', PAYLOAD)).accepted).toBe(0)
  })

  test('BASE64 / HEX 编码的载荷按 UTF-8 解出后照常入库', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const base64 = Buffer.from(PAYLOAD, 'utf8').toString('base64')
    expect((await service.ingestConnection('21', 'topic', base64, 'BASE64')).accepted).toBe(1)
    const hex = Buffer.from(PAYLOAD, 'utf8').toString('hex')
    expect((await service.ingestConnection('21', 'topic', hex, 'HEX')).accepted).toBe(1)
  })
})
